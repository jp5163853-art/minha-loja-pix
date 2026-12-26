const express = require("express");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");
const { Resend } = require("resend");

const app = express();

app.use(express.json());

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

// Proteção do painel administrativo
function protegerAdmin(req, res, next) {
    const auth = req.headers.authorization || "";

    if (!process.env.ADMIN_USER ||
        !process.env.ADMIN_PASSWORD) {
        return res.status(503).send("Admin não configurado.");
    }

    if (!auth.startsWith("Basic ")) {
        res.set("WWW-Authenticate", 'Basic realm="Minha Loja PIX"');
        return res.status(401).send("Acesso restrito.");
    }

    let dados;

    try {
        dados = Buffer.from(
            auth.substring(6), "base64"
        ).toString("utf8");
    } catch (erro) {
        return res.status(401).send("Acesso negado.");
    }

    const separador = dados.indexOf(":");

    if (separador < 0) {
        return res.status(401).send("Acesso negado.");
    }

    const usuario = dados.substring(0, separador);
    const senha = dados.substring(separador + 1);

    function comparar(a, b) {
        const x = Buffer.from(a);
        const y = Buffer.from(b);

        return x.length === y.length &&
            crypto.timingSafeEqual(x, y);
    }

    if (
        comparar(usuario, process.env.ADMIN_USER) &&
        comparar(senha, process.env.ADMIN_PASSWORD)
    ) {
        return next();
    }

    res.set("WWW-Authenticate", 'Basic realm="Minha Loja PIX"');
    return res.status(401).send("Usuário ou senha incorretos.");
}

// Proteger painel e rotas administrativas
app.use((req, res, next) => {
    if (
        req.path === "/admin.html" ||
        req.path.startsWith("/api/admin/")
    ) {
        return protegerAdmin(req, res, next);
    }

    next();
});

app.use(express.static(path.join(__dirname, "public")));

// Criar tabelas
async function iniciarBanco() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS produtos (
            id SERIAL PRIMARY KEY,
            nome TEXT NOT NULL,
            preco NUMERIC(10,2) NOT NULL
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS pedidos (
            id SERIAL PRIMARY KEY,
            produto_id INTEGER REFERENCES produtos(id),
            nome_produto TEXT NOT NULL,
            preco NUMERIC(10,2) NOT NULL,
            status TEXT NOT NULL DEFAULT 'aguardando pagamento',
            criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            aprovado_em TIMESTAMP,
            email_comprador TEXT
        )
    `);

    await pool.query(`
        ALTER TABLE pedidos
        ADD COLUMN IF NOT EXISTS email_comprador TEXT
    `);

    await pool.query(`
        ALTER TABLE pedidos
        ADD COLUMN IF NOT EXISTS email_status TEXT DEFAULT 'pendente'
    `);

    await pool.query(`
        ALTER TABLE pedidos
        ADD COLUMN IF NOT EXISTS email_enviado_em TIMESTAMP
    `);

    await pool.query(`
        ALTER TABLE pedidos
        ADD COLUMN IF NOT EXISTS email_erro TEXT
    `);

    // Controle de entrega
    await pool.query(`
        ALTER TABLE pedidos
        ADD COLUMN IF NOT EXISTS entrega_status TEXT DEFAULT 'pendente'
    `);

    await pool.query(`
        ALTER TABLE pedidos
        ADD COLUMN IF NOT EXISTS entregado_em TIMESTAMP
    `);
}

// PIX
app.get("/api/pix", (req, res) => {
    res.json({
        chave: process.env.CHAVE_PIX || ""
    });
});

// Listar produtos
app.get("/api/produtos", async (req, res) => {
    try {
        const resultado = await pool.query(
            "SELECT * FROM produtos ORDER BY id DESC"
        );
        res.json(resultado.rows);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: "Erro ao buscar produtos" });
    }
});

// Cadastrar produto
app.post("/api/produtos", protegerAdmin, async (req, res) => {
    const { nome, preco } = req.body;

    if (!nome || !Number.isFinite(Number(preco)) ||
        Number(preco) <= 0) {
        return res.status(400).json({
            erro: "Nome e preço válido são obrigatórios."
        });
    }

    try {
        const resultado = await pool.query(
            `INSERT INTO produtos (nome, preco)
             VALUES ($1, $2) RETURNING *`,
            [nome.trim(), Number(preco)]
        );

        res.json({
            mensagem: "Produto cadastrado!",
            produto: resultado.rows[0]
        });
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: "Erro ao cadastrar produto" });
    }
});

// Criar pedido
app.post("/api/pedidos", async (req, res) => {
    const produtoId = Number(req.body.produto_id);
    const email = String(req.body.email || "").trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({
            erro: "Informe um e-mail válido."
        });
    }

    if (!Number.isInteger(produtoId) || produtoId <= 0) {
        return res.status(400).json({ erro: "Produto inválido." });
    }

    try {
        const produto = await pool.query(
            "SELECT * FROM produtos WHERE id = $1",
            [produtoId]
        );

        if (produto.rows.length === 0) {
            return res.status(404).json({ erro: "Produto não encontrado." });
        }

        const p = produto.rows[0];

        const pedido = await pool.query(
            `INSERT INTO pedidos
             (produto_id, nome_produto, preco, email_comprador)
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [p.id, p.nome, p.preco, email]
        );

        res.json({
            pedido: pedido.rows[0],
            chave_pix: process.env.CHAVE_PIX || ""
        });
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: "Erro ao criar pedido." });
    }
});

// Consultar status do pedido
app.get("/api/pedidos/:id", async (req, res) => {
    try {
        const resultado = await pool.query(
            "SELECT id, nome_produto, preco, status FROM pedidos WHERE id = $1",
            [req.params.id]
        );

        if (!resultado.rows.length) {
            return res.status(404).json({ erro: "Pedido não encontrado." });
        }

        res.json(resultado.rows[0]);
    } catch (erro) {
        res.status(500).json({ erro: "Erro ao consultar pedido." });
    }
});

// Listar pedidos no painel
app.get("/api/admin/pedidos", async (req, res) => {
    try {
        const resultado = await pool.query(
            "SELECT * FROM pedidos ORDER BY id DESC"
        );
        res.json(resultado.rows);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: "Erro ao listar pedidos." });
    }
});

// Aprovar pagamento manualmente
app.post("/api/admin/pedidos/:id/aprovar", async (req, res) => {
    try {
        const resultado = await pool.query(
            `UPDATE pedidos
             SET status = 'pagamento aprovado',
                 aprovado_em = CURRENT_TIMESTAMP
             WHERE id = $1
             AND status = 'aguardando pagamento'
             RETURNING *`,
            [req.params.id]
        );

        if (!resultado.rows.length) {
            return res.status(400).json({
                erro: "Pedido inexistente ou já processado."
            });
        }

        res.json({
            mensagem: "Pagamento aprovado.",
            pedido: resultado.rows[0]
        });
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: "Erro ao aprovar pagamento." });
    }
});

// Marcar pedido como entregue
app.post("/api/admin/pedidos/:id/entregar", async (req, res) => {
    try {
        const resultado = await pool.query(
            `UPDATE pedidos
             SET entrega_status = 'entregue',
                 entregado_em = CURRENT_TIMESTAMP
             WHERE id = $1
             AND status = 'pagamento aprovado'
             AND COALESCE(entrega_status, 'pendente') = 'pendente'
             RETURNING *`,
            [req.params.id]
        );

        if (!resultado.rows.length) {
            return res.status(400).json({
                erro: "Pedido não encontrado, não aprovado ou já entregue."
            });
        }

        res.json({
            mensagem: "Entrega registrada com sucesso!",
            pedido: resultado.rows[0]
        });

    } catch (erro) {
        console.error(erro);
        res.status(500).json({
            erro: "Erro ao registrar entrega."
        });
    }
});

// Status da loja
app.get("/api/status", (req, res) => {
    res.json({
        loja: "Minha Loja PIX",
        status: "online"
    });
});

const PORT = process.env.PORT || 3000;

iniciarBanco()
    .then(() => {
        app.listen(PORT, () => {
            console.log("Loja iniciada na porta " + PORT);
        });
    })
    .catch((erro) => {
        console.error("Erro ao iniciar banco:", erro);
        process.exit(1);
    });



