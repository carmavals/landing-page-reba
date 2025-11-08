// server.js
import express from "express";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(express.static("public"));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// --- Función para subir archivo a GitHub ---
async function pushFileToGithub({ owner, repo, pathOnRepo, contentStr, commitMessage, token }) {
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${pathOnRepo}`;

  // Buscar si ya existe el archivo
  let sha = null;
  const getRes = await fetch(apiUrl, {
    headers: { Authorization: `Bearer ${token}`, "User-Agent": owner },
  });
  if (getRes.status === 200) {
    const data = await getRes.json();
    sha = data.sha;
  }

  // Subir archivo actualizado
  const body = {
    message: commitMessage,
    content: Buffer.from(contentStr, "utf8").toString("base64"),
    committer: { name: owner, email: `${owner}@users.noreply.github.com` },
  };
  if (sha) body.sha = sha;

  const putRes = await fetch(apiUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": owner,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!putRes.ok) {
    const txt = await putRes.text();
    throw new Error(`Error al subir archivo: ${putRes.status} ${txt}`);
  }

  return await putRes.json();
}

// --- Ruta para subir newsletter ---
app.post("/upload-newsletter", async (req, res) => {
  console.log("📩 BODY RECIBIDO:", req.body); // 👈 agrega esto
  try {
    const { title, content, video } = req.body;
    const adminToken = req.headers["x-admin-token"];

    if (adminToken !== process.env.ADMIN_TOKEN) {
      return res.status(401).send("Token inválido");
    }

    if (!title || !content) {
      return res.status(400).send("Falta título o contenido");
    }

    const owner = process.env.GITHUB_OWNER;
    const repo = process.env.GITHUB_REPO;
    const githubToken = process.env.GITHUB_TOKEN;
    const filePath = "noticias.html";

    // --- Descargar el archivo existente desde GitHub ---
    const getRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`, {
      headers: { Authorization: `Bearer ${githubToken}` },
    });

    if (!getRes.ok) {
      const txt = await getRes.text();
      throw new Error(`Error al obtener archivo remoto: ${txt}`);
    }

    const fileData = await getRes.json();
    const html = Buffer.from(fileData.content, "base64").toString("utf8");

    // --- Crear el nuevo bloque HTML ---
    let newBlock = `
      <div class="newsletter-card">
        <h3>${title}</h3>
        <p>${content}</p>
    `;
    if (video && video.trim() !== "") {
      newBlock += `<a href="${video}" target="_blank" rel="noopener noreferrer">Ver video</a>`;
    }
    newBlock += `</div>\n`;

    // --- Insertar el nuevo bloque ---
    let updatedHtml = html; // valor por defecto
    const newsletterRegex = /(<div[^>]*id=["']newsletterGrid["'][^>]*>)([\s\S]*?)(<\/div>\s*<\/section>)/i;

    if (newsletterRegex.test(html)) {
      updatedHtml = html.replace(newsletterRegex, (match, openDiv, inner, closeDiv) => {
        return `${openDiv}${inner}\n${newBlock}${closeDiv}`;
      });
    } else {
      // Fallback: insertar antes del cierre del body si no se encuentra el grid
      updatedHtml = html.replace(/<\/body>/i, `${newBlock}</body>`);
    }

    // --- Subir archivo actualizado ---
    const result = await pushFileToGithub({
      owner,
      repo,
      pathOnRepo: filePath,
      contentStr: updatedHtml,
      commitMessage: `📰 Nuevo boletín: ${title}`,
      token: githubToken,
    });

    res.send(`✅ Subido correctamente: ${result.content.path}`);
  } catch (err) {
    console.error(err);
    res.status(500).send(err.message);
  }
});

// --- Iniciar servidor ---
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
