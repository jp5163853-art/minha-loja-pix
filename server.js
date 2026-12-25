
const express = require("express");
const path = require("path");
const { Pool } = require("pg");

const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

// Criar tabela de produtos
async function iniciarBanco() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS produtos (
            id SERIAL PRIMARY KEY,
            nome TEXT NOT NULL,
            preco NUMERIC(10,2) NOT NULL
        )
    `);
}

// Configuração PIX
app.get("/api/pix", (req, res) => {
    res.json({
        chave: process.env.CHAVE_PIX || ""
    });
});

app.post("/api/pix", (req, res) => {
    const { chave } = req.body;

    if (!chave || !chave.trim()) {
        return res.status(400).json({
            erro: "Chave PIX inválida"
        });
    }

    if (chave !== process.env.CHAVE_PIX) {
        return res.status(403).json({
            erro: "A chave PIX deve ser configurada na Render"
        });
    }

    res.json({
        mensagem: "Chave PIX configurada"
    });
});

// Listar produtos salvos
app.get("/api/produtos", async (req, res) => {
    try {
        const resultado = await pool.query(
            "SELECT * FROM produtos ORDER BY id DESC"
        );

        res.json(resultado.rows);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({
            erro: "Erro ao buscar produtos"
        });
    }
});

// Cadastrar produto no banco
app.post("/api/produtos", async (req, res) => {
    const { nome, preco } = req.body;

    if (
        !nome ||
        !Number.isFinite(Number(preco)) ||
        Number(preco) <= 0
    ) {
        return res.status(400).json({
            erro: "Nome e preço válido são obrigatórios."
        });
    }

    try {
        const resultado = await pool.query(
            "INSERT INTO produtos (nome, preco) VALUES ($1, $2) RETURNING *",
            [nome.trim(), Number(preco)]
        );

        res.json({
            mensagem: "Produto cadastrado!",
            produto: resultado.rows[0]
        });
    } catch (erro) {
        console.error(erro);
        res.status(500).json({
            erro: "Erro ao cadastrar produto"
        });
    }
});

// Painel administrativo
app.get("/admin.html", (req, res) => {
    res.sendFile(
        path.join(__dirname, "public", "admin.html")
    );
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
        console.error("Erro ao iniciar banco de dados:", erro);
        process.exit(1);
    });
