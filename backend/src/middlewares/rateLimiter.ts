import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { Request, Response } from "express";
import { db } from "../db";
import { getAuthUserId } from "../utils/types";
import { getClientIp, getVerifiedTokenUserId } from "../utils/webClient";

// Limites assouplies uniquement en développement local explicite (NODE_ENV=development) :
// une recette ou une production sans NODE_ENV garde les limites strictes.
const isDevelopment = process.env.NODE_ENV === "development";

/** Limite réglable par variable d'environnement (entier positif), sinon valeur par défaut. */
const limitFromEnv = (name: string, fallback: number): number => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

/*
 * Les limites ci-dessous visent les abus automatisés (scripts, robots), pas l'usage normal : un
 * écran de l'appli fait plusieurs appels, et les utilisateurs mobiles d'un même opérateur partagent
 * souvent la même IP publique. Les protections fines restent par compte (authServices :
 * échecs de connexion par identifiant, essais de code, un e-mail par adresse et par minute).
 */
const GENERAL_WINDOW_MS = 60 * 1000;
const GENERAL_MAX_PER_USER = limitFromEnv("RATE_LIMIT_PER_USER_PER_MINUTE", 300);
const GENERAL_MAX_PER_IP = limitFromEnv("RATE_LIMIT_PER_IP_PER_MINUTE", 600);

// Clé par visiteur : IP transmise par le proxy Next.js du site (si authentifié), sinon IP de la connexion
const clientKey = (req: Request) => ipKeyGenerator(getClientIp(req));

// Clé du limiteur général : l'utilisateur d'un JWT vérifié (quota propre à chaque compte, même derrière
// l'IP partagée d'un opérateur mobile ou d'une entreprise), sinon l'IP du visiteur.
const generalKey = (req: Request) => {
  const userId = getVerifiedTokenUserId(req);
  return userId ? `user:${userId}` : clientKey(req);
};

// Clé des limiteurs placés après AuthMiddleware.authenticate : l'utilisateur authentifié.
const authenticatedUserKey = (req: Request) => {
  const userId = getAuthUserId(req);
  return userId ? `user:${userId}` : clientKey(req);
};

const GENERAL_LIMIT_MESSAGE = "Trop de requêtes en peu de temps. Veuillez réessayer dans une minute.";

/**
 * Limiteur général de l'API, sur une fenêtre courte (1 minute) : un blocage éventuel se lève vite.
 * 300 requêtes par minute et par compte connecté, 600 par IP sans compte (IP partagées des
 * opérateurs mobiles, rendus serveur du site).
 */
export const generalLimiter = rateLimit({
  windowMs: GENERAL_WINDOW_MS,
  max: (req: Request) => (getVerifiedTokenUserId(req) ? GENERAL_MAX_PER_USER : GENERAL_MAX_PER_IP),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generalKey,
  message: { status: 429, success: false, error: GENERAL_LIMIT_MESSAGE, message: GENERAL_LIMIT_MESSAGE },
});

const CREATION_LIMIT_MESSAGE =
  "Vous avez effectué trop de créations en peu de temps. Veuillez réessayer dans une heure.";

/**
 * Créations (commandes, demandes, propositions, profils, plats, annonces GP) : 60 par heure, par
 * utilisateur et par route. À placer après AuthMiddleware.authenticate.
 */
export const creationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: limitFromEnv("RATE_LIMIT_CREATIONS_PER_HOUR", 60),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) =>
    `${authenticatedUserKey(req)}|${req.method} ${req.baseUrl}${req.route?.path ?? req.path}`,
  message: { status: 429, success: false, error: CREATION_LIMIT_MESSAGE, message: CREATION_LIMIT_MESSAGE },
});

const UPLOAD_LIMIT_MESSAGE =
  "Vous avez envoyé trop de fichiers en peu de temps. Veuillez réessayer dans une heure.";

/**
 * Envois de fichiers : 200 requêtes par heure et par utilisateur (JWT vérifié, sinon IP), soit de
 * quoi illustrer des dizaines de plats. Placé avant AuthMiddleware.authenticate : les tentatives
 * répétées ne déclenchent pas une requête en base chacune.
 */
export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: limitFromEnv("RATE_LIMIT_UPLOADS_PER_HOUR", 200),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generalKey,
  message: { status: 429, success: false, error: UPLOAD_LIMIT_MESSAGE, message: UPLOAD_LIMIT_MESSAGE },
});

const AUTH_WINDOW_MS = isDevelopment ? 1000 : 15 * 60 * 1000;

// Une seule alerte admin par IP et par fenêtre : sans cela, chaque requête bloquée créerait
// une notification par administrateur (saturation de la base exploitable par un attaquant).
const alertedIps = new Map<string, number>();

const shouldAlertForIp = (ip: string): boolean => {
  const now = Date.now();
  for (const [key, expiresAt] of alertedIps) {
    if (expiresAt <= now) alertedIps.delete(key);
  }
  if (alertedIps.has(ip)) return false;
  alertedIps.set(ip, now + AUTH_WINDOW_MS);
  return true;
};

const AUTH_LIMIT_MESSAGE =
  "Trop de tentatives depuis votre connexion. Veuillez réessayer dans quelques minutes.";

/** Réponse 429 des routes d'authentification, avec journalisation et alerte des administrateurs. */
const authLimitHandler = async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const targetUrl = req.originalUrl.split("?")[0].slice(0, 100);
  const timestamp = new Date().toISOString();

  // 1. Journalisation dans les logs serveur (Audit de Sécurité)
  console.warn(
    `🚨 [ALERTE SÉCURITÉ - BRUTE FORCE DETECTÉ] IP: ${ip} | Route: ${targetUrl} | Date: ${timestamp}`
  );

  // 2. Notification en temps réel des administrateurs dans la BDD (une fois par IP et par fenêtre)
  if (shouldAlertForIp(ip)) {
    try {
      const admins = await db.user.findMany({
        where: { role: "admin" },
        select: { id: true },
      });

      if (admins.length > 0) {
        await db.notification.createMany({
          data: admins.map((admin) => ({
            user_id: admin.id,
            type: "security_alert",
            titre: "Alerte Sécurité : Attaque Brute Force",
            message: `Tentatives massives échouées depuis l'IP ${ip} sur ${targetUrl}. L'IP a été limitée pendant 15 minutes.`,
            data: { ip, targetUrl, timestamp },
          })),
        });
      }
    } catch (err) {
      console.error("Erreur enregistrement alerte sécurité admin:", err);
    }
  }

  // 3. Réponse d'erreur 429
  return res.status(429).json({
    status: 429,
    success: false,
    error: AUTH_LIMIT_MESSAGE,
    message: AUTH_LIMIT_MESSAGE,
  });
};

/**
 * Connexion, vérification d'e-mail, nouveau mot de passe : seuls les ÉCHECS comptent (30 par IP et
 * par 15 minutes). Un utilisateur qui se connecte normalement n'est jamais bloqué ; la force brute
 * reste aussi bornée par compte (authServices).
 */
export const authLimiter = rateLimit({
  windowMs: AUTH_WINDOW_MS,
  max: isDevelopment ? 1000 : limitFromEnv("RATE_LIMIT_AUTH_FAILURES_PER_15_MIN", 30),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientKey,
  handler: authLimitHandler,
});

/**
 * Inscription, renvoi de code, mot de passe oublié : routes qui créent un compte ou envoient un
 * e-mail, toutes les requêtes comptent (20 par IP et par 15 minutes) contre l'envoi massif.
 */
export const authEmailLimiter = rateLimit({
  windowMs: AUTH_WINDOW_MS,
  max: isDevelopment ? 1000 : limitFromEnv("RATE_LIMIT_AUTH_EMAILS_PER_15_MIN", 20),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientKey,
  handler: authLimitHandler,
});
