// Met les captures d'écran du téléphone au format demandé par Google Play (9:16, 1080 x 1920).
// 1. Copiez vos captures (PNG ou JPEG) dans store-assets/captures-brutes/
// 2. Lancez, depuis la racine du projet : node store-assets/preparer-captures.js
// 3. Les images prêtes sont dans store-assets/captures/ (à importer dans la Play Console)
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const source = path.join(__dirname, "captures-brutes");
const target = path.join(__dirname, "captures");
fs.mkdirSync(source, { recursive: true });
fs.mkdirSync(target, { recursive: true });

(async () => {
  const files = fs.readdirSync(source).filter((f) => /\.(png|jpe?g)$/i.test(f));
  if (files.length === 0) {
    console.log(`Aucune capture trouvée : copiez-les dans ${source}`);
    return;
  }
  for (const [index, file] of files.entries()) {
    const out = path.join(target, `capture-${index + 1}.png`);
    // Capture entière, centrée sur un fond vert foncé de l'appli (rien n'est coupé)
    await sharp(path.join(source, file))
      .resize(1080, 1920, { fit: "contain", background: "#0B3B24" })
      .png()
      .toFile(out);
    console.log(`${file} → ${path.relative(process.cwd(), out)}`);
  }
})();
