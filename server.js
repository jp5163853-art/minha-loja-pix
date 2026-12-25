
const express = require("express");
const path = require("path");
const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

let produtos = [];
app.get("/api/pix", (req, res) => {
    res.json({
        chave: process.env.CHAVE_PIX || ""
    });
});

app.post("/api/pix", (req, res) => {
    const { chave } = req.body;

    if (!chave || !chave.trim()) {
        return res.status(400).json({ erro: "Chave PIX inválida" });
    }

    if (chave !== process.env.CHAVE_PIX) {
        return res.status(403).json({
            erro: "A chave PIX deve ser configurada na Render"
        });
    }

    res.json({ mensagem: "Chave PIX configurada" });
});

app.get("/api/produtos", (req, res) => {
    res.json(produtos);
});

app.post("/api/produtos", (req, res) => {
    const { nome, preco } = req.body;

    if (!nome || !Number.isFinite(Number(preco)) || Number(preco) <= 0) {
        return res.status(400).json({
            erro: "Nome e preço válido são obrigatórios."
        });
    }

    produtos.push({
        nome: nome.trim(),
        preco: Number(preco)
    });

    res.json({ mensagem: "Produto cadastrado!" });
});

app.get("/admin.html", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.get("/api/status", (req, res) => {
    res.json({
        loja: "Minha Loja PIX",
        status: "online"
    });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log("Loja iniciada na porta " + PORT);
});
