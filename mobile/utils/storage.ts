import { DeviceEventEmitter, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/** Émis à chaque ouverture de session (jeton d'authentification enregistré), quel que soit l'écran. */
export const SESSION_STARTED_EVENT = "dabari_session_started";

/*
 * Copie en mémoire du jeton de session : chaque appel à l'API le lit, et une lecture SecureStore
 * (déchiffrement par le trousseau / Keystore) coûte bien plus qu'une lecture mémoire. La copie ne
 * vit que le temps du processus et suit chaque écriture / suppression faite par ce module (seul
 * point d'accès au jeton). Les autres clés sont toujours lues dans le stockage.
 */
const CACHED_KEY = "token";
let cachedToken: string | null | undefined; // undefined : pas encore lu
// Incrémenté à chaque écriture / suppression : une lecture commencée avant ne remplace pas la copie
let tokenVersion = 0;

export async function saveSecureToken(key: string, value: string): Promise<void> {
  if (key === CACHED_KEY) {
    tokenVersion++;
    cachedToken = undefined;
  }
  if (Platform.OS === "web") {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      console.warn("localStorage error:", e);
    }
  } else {
    await SecureStore.setItemAsync(key, value);
  }
  if (key === CACHED_KEY) {
    tokenVersion++;
    cachedToken = value;
  }
  // Connexion, inscription ou réinitialisation : l'appareil s'inscrit aux notifications push
  if (key === "token") DeviceEventEmitter.emit(SESSION_STARTED_EVENT);
}

export async function getSecureToken(key: string): Promise<string | null> {
  if (key === CACHED_KEY && cachedToken !== undefined) return cachedToken;
  const versionAtStart = tokenVersion;
  let value: string | null;
  if (Platform.OS === "web") {
    try {
      value = localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  } else {
    value = await SecureStore.getItemAsync(key);
  }
  if (key === CACHED_KEY && versionAtStart === tokenVersion) cachedToken = value;
  return value;
}

export async function deleteSecureToken(key: string): Promise<void> {
  // Oubli immédiat, même si la suppression dans le stockage échoue : la session est close
  if (key === CACHED_KEY) {
    tokenVersion++;
    cachedToken = null;
  }
  if (Platform.OS === "web") {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      console.warn("localStorage remove error:", e);
    }
  } else {
    // Depuis le SDK 58, iOS rejette la promesse si le trousseau refuse la suppression : on garde
    // l'ancien comportement (pas d'exception) pour que la déconnexion et la redirection aboutissent.
    try {
      await SecureStore.deleteItemAsync(key);
    } catch (e) {
      console.warn("SecureStore delete error:", e);
    }
  }
}

/** Panier de plats en cours (fiche traiteur → écran de commande). */
export const CART_STORAGE_KEY = "dabari_cart";

/**
 * Déconnexion : supprime le jeton et les données propres à l'utilisateur (panier), pour que le
 * compte suivant sur cet appareil ne retrouve pas le panier du précédent.
 */
export async function clearUserSession(): Promise<void> {
  await deleteSecureToken("token");
  await deleteSecureToken(CART_STORAGE_KEY);
}
