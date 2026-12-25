
const express = require("express");
const path = require("path");
const app = express();

app.use(express.json());

app.use(express.static(path.join(__dirname, "public")));
let produtos = [];

app.get("/api/produtos", (req, res) => {
    res.json(produtos);
});

app.post("/api/produtos", (req, res) => {
    const { nome, preco } = req.body;

    produtos.push({
        nome,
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
