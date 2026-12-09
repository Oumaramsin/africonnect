// Garantit un compte administrateur de développement dans la base Docker locale (jamais en production) :
// créé s'il n'existe pas, laissé tel quel sinon. Lancé par docker/dev-api.sh.
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const EMAIL = "admin@africonnect.app";
const PASSWORD = "password123";

async function main() {
  const url = process.env.DATABASE_URL || "";
  if (!/@(localhost|127\.0\.0\.1|db)(:\d+)?\//.test(url)) {
    console.log("[api] Base non locale : compte admin de développement non créé.");
    return;
  }
  const db = new PrismaClient();
  try {
    const existing = await db.user.findUnique({ where: { email: EMAIL } });
    if (existing) {
      // Rôle exact attendu par l'API (« admin » en minuscules) pour accéder au back-office
      if (existing.role !== "admin") {
        await db.user.update({ where: { id: existing.id }, data: { role: "admin" } });
        await db.profile.updateMany({ where: { id: existing.id }, data: { role: "admin" } });
      }
      console.log(`[api] Compte admin de développement : ${EMAIL} (déjà présent).`);
      return;
    }
    await db.user.create({
      data: {
        email: EMAIL,
        password: await bcrypt.hash(PASSWORD, 10),
        is_email_verified: true,
        role: "admin",
        profile: {
          create: { full_name: "Administrateur Dabari (dev)", email: EMAIL, city: "Paris", role: "admin" },
        },
      },
    });
    console.log(`[api] Compte admin de développement créé : ${EMAIL} / ${PASSWORD}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error("[api] Création du compte admin de développement impossible :", error.message);
});
