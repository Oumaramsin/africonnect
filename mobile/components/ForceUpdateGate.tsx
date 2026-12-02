import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  DeviceEventEmitter,
  Linking,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { apiFetch } from "../utils/api";
import { APP_PLATFORM, APP_VERSION, UPDATE_REQUIRED_EVENT } from "../utils/appVersion";
import { hideSplash } from "../utils/splash";

/*
 * Pop-up bloquante de mise à jour obligatoire. Elle s'affiche :
 * - à l'ouverture et à chaque retour dans l'application, si l'API indique que la version installée
 *   est plus ancienne que la version minimale ;
 * - dès qu'un appel de l'API est refusé pour cette raison (réponse 426).
 * Elle ne peut pas être fermée : le seul bouton ouvre la fiche de l'application sur le store.
 */

type VersionInfo = { minVersion: string | null; storeUrl: string | null; updateRequired: boolean };

// Vérification au retour dans l'application : au plus une fois toutes les 10 minutes
const RECHECK_INTERVAL_MS = 10 * 60_000;

export default function ForceUpdateGate() {
  const [required, setRequired] = useState(false);
  const [minVersion, setMinVersion] = useState<string | null>(null);
  const [storeUrl, setStoreUrl] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const lastCheckRef = useRef(0);
  const checkingRef = useRef(false);

  const checkVersion = useCallback(async (force = false) => {
    if (!APP_PLATFORM || checkingRef.current) return;
    if (!force && Date.now() - lastCheckRef.current < RECHECK_INTERVAL_MS) return;
    checkingRef.current = true;
    lastCheckRef.current = Date.now();
    try {
      const query = `platform=${APP_PLATFORM}&version=${encodeURIComponent(APP_VERSION)}`;
      const response = await apiFetch(`/app/version?${query}`, { skipAuth: true, timeoutMs: 10_000 });
      if (!response.ok) return;
      const data = (await response.json()) as Partial<VersionInfo>;
      setMinVersion(typeof data.minVersion === "string" ? data.minVersion : null);
      setStoreUrl(typeof data.storeUrl === "string" ? data.storeUrl : null);
      setRequired(data.updateRequired === true);
    } catch {
      // Hors ligne : la vérification sera refaite au prochain appel ou retour dans l'application
      lastCheckRef.current = 0;
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!APP_PLATFORM) return;
    checkVersion(true);

    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") checkVersion();
    });
    // Appel refusé par l'API (426) : pop-up immédiate, puis lecture du lien du store
    const updateSub = DeviceEventEmitter.addListener(UPDATE_REQUIRED_EVENT, () => {
      setRequired(true);
      checkVersion(true);
    });
    return () => {
      appStateSub.remove();
      updateSub.remove();
    };
  }, [checkVersion]);

  // La pop-up ne doit pas rester cachée derrière l'écran de démarrage
  useEffect(() => {
    if (required) hideSplash();
  }, [required]);

  const openStore = async () => {
    if (!storeUrl || opening) return;
    setOpening(true);
    try {
      await Linking.openURL(storeUrl);
    } catch {
      // Store introuvable : l'utilisateur peut toujours mettre à jour depuis le store lui-même
    } finally {
      setOpening(false);
    }
  };

  if (!APP_PLATFORM) return null;

  const storeName = APP_PLATFORM === "ios" ? "l'App Store" : "le Play Store";

  return (
    <Modal
      visible={required}
      transparent
      animationType="fade"
      statusBarTranslucent
      // Bouton retour Android : la pop-up reste affichée (mise à jour obligatoire)
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconOuter}>
            <View style={styles.iconInner}>
              <Ionicons name="cloud-download" size={34} color="#FFFFFF" />
            </View>
          </View>

          <Text style={styles.title}>Mise à jour requise</Text>
          <Text style={styles.subtitle}>
            Une nouvelle version de Dabari est disponible. Pour continuer à utiliser l'application,
            installez-la depuis {storeName}.
          </Text>

          <View style={styles.versionBox}>
            <View style={styles.versionRow}>
              <Text style={styles.versionLabel}>Version installée</Text>
              <Text style={styles.versionValue}>{APP_VERSION}</Text>
            </View>
            {Boolean(minVersion) && (
              <View style={styles.versionRow}>
                <Text style={styles.versionLabel}>Version minimale</Text>
                <Text style={[styles.versionValue, styles.versionHighlight]}>{minVersion}</Text>
              </View>
            )}
          </View>

          {storeUrl ? (
            <TouchableOpacity
              style={[styles.primaryBtn, opening && styles.btnDisabled]}
              onPress={openStore}
              disabled={opening}
              activeOpacity={0.85}
            >
              {opening ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <View style={styles.btnRow}>
                  <Ionicons name="download-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>Mettre à jour</Text>
                </View>
              )}
            </TouchableOpacity>
          ) : (
            <Text style={styles.notice}>Ouvrez {storeName} et recherchez « Dabari » pour la mettre à jour.</Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 28,
    paddingBottom: 22,
    alignItems: "center",
  },
  iconOuter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: "#DCFCE7",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  iconInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#1D6B45",
    justifyContent: "center",
    alignItems: "center",
  },
  title: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0F172A",
    textAlign: "center",
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: "#475569",
    textAlign: "center",
    marginBottom: 18,
  },
  versionBox: {
    width: "100%",
    borderWidth: 1,
    borderColor: "rgba(29, 107, 69, 0.25)",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
    marginBottom: 20,
  },
  versionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  versionLabel: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "600",
  },
  versionValue: {
    fontSize: 13,
    color: "#0F172A",
    fontWeight: "700",
  },
  versionHighlight: {
    color: "#1D6B45",
    fontWeight: "900",
  },
  primaryBtn: {
    width: "100%",
    backgroundColor: "#1D6B45",
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.6,
  },
  btnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
  notice: {
    fontSize: 13,
    lineHeight: 19,
    color: "#475569",
    textAlign: "center",
  },
});
