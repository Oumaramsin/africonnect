import React, { useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  Image,
  Switch,
  ActivityIndicator,
  Alert,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { getSecureToken } from "../../../utils/storage";
import { apiFetch, getApiErrorMessage, getErrorMessage } from "../../../utils/api";
import {
  MAX_IMAGES_PER_UPLOAD,
  PickedImage,
  filterPickedImages,
  uploadImages,
} from "../../../utils/imageValidation";
import { showErrorAlert } from "../../../utils/alerts";

import { CUISINES } from "../../../utils/constants";
import AppKeyboardScrollView from "../../../components/AppKeyboardScrollView";
import OrderEditModal from "../../../components/OrderEditModal";

export default function TraiteurDishFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const isEditing = Boolean(params?.id);

  const [name, setName] = useState(
    typeof params?.name === "string" ? params.name : "",
  );
  const [description, setDescription] = useState(
    typeof params?.description === "string" ? params.description : "",
  );
  const [price, setPrice] = useState(
    typeof params?.price === "string" ? params.price : "",
  );
  const [cuisineType, setCuisineType] = useState(
    typeof params?.cuisine_type === "string" ? params.cuisine_type : "Sénégalais",
  );
  const [isAvailable, setIsAvailable] = useState(
    params?.is_available === "false" ? false : true,
  );
  const [error, setError] = useState("");
  // Pop-up de confirmation affichée une fois le plat enregistré
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [imageUris, setImageUris] = useState<string[]>(() => {
    if (typeof params?.image_urls === "string") {
      try {
        return JSON.parse(params.image_urls);
      } catch (e) {
        return [];
      }
    }
    return [];
  });

  // Verrou anti double soumission (l'état `saving` n'est pas encore à jour au second appui)
  const submittingRef = useRef(false);
  // Type et taille des photos choisies, par URI locale (utiles à l'envoi)
  const pickedImagesRef = useRef(new Map<string, PickedImage>());
  // Photos déjà envoyées (URI locale → URL distante) : une relance ne les renvoie pas et garde
  // un corps de requête identique (même clé d'idempotence, donc pas de plat en double)
  const uploadedUrlsRef = useRef(new Map<string, string>());
  const goToMenu = () => {
    setShowSuccessModal(false);
    router.replace("/profil/traiteur");
  };

  const pickImages = async () => {
    const remainingSlots = MAX_IMAGES_PER_UPLOAD - imageUris.length;
    if (remainingSlots <= 0) {
      showErrorAlert(
        "Limite atteinte",
        `${MAX_IMAGES_PER_UPLOAD} photos maximum par plat. Retirez une photo pour en ajouter une autre.`,
      );
      return;
    }

    try {
      const permissionResult =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert(
          "Permission requise",
          "Veuillez autoriser l'accès à vos photos pour illustrer vos plats.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: remainingSlots,
        quality: 0.8,
      });

      if (!result.canceled && result.assets) {
        // JPEG, PNG ou WebP de 20 Mo maximum (réduites avant l'envoi), 5 photos au total
        const { accepted, rejectionMessage } = filterPickedImages(
          result.assets,
          remainingSlots,
        );
        accepted.forEach((asset) => pickedImagesRef.current.set(asset.uri, asset));
        if (accepted.length > 0) {
          setImageUris((prev) =>
            [...prev, ...accepted.map((asset) => asset.uri)].slice(0, MAX_IMAGES_PER_UPLOAD),
          );
        }
        if (rejectionMessage) {
          showErrorAlert("Photos non ajoutées", rejectionMessage);
        }
      }
    } catch (err) {
      console.warn("Erreur sélection photos:", err);
    }
  };

  const removeImage = (indexToRemove: number) => {
    setImageUris((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    setError("");

    if (!name.trim()) {
      setError("Veuillez indiquer le nom du plat.");
      return;
    }

    if (!price.trim() || isNaN(parseFloat(price)) || parseFloat(price) <= 0) {
      setError("Veuillez renseigner un prix valide (supérieur à 0 €).");
      return;
    }

    if (!cuisineType) {
      setError("Veuillez choisir une spécialité culinaire.");
      return;
    }

    if (imageUris.length === 0) {
      setError("Veuillez ajouter au moins une photo pour illustrer votre plat.");
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    let succeeded = false;

    try {
      const token = await getSecureToken("token");
      if (!token) {
        router.push("/login");
        return;
      }

      // Distinguer images déjà distantes (URL commençant par http) des fichiers locaux ;
      // les photos locales déjà envoyées lors d'une tentative précédente ne sont pas renvoyées
      const isRemote = (uri: string) => uri.startsWith("http");
      const urisToUpload = imageUris.filter(
        (uri) => !isRemote(uri) && !uploadedUrlsRef.current.has(uri),
      );

      if (urisToUpload.length > 0) {
        const upload = await uploadImages(
          urisToUpload.map((uri) => pickedImagesRef.current.get(uri) ?? { uri }),
          "dishes",
        );
        if (!upload.ok) {
          setError(upload.error);
          return;
        }
        urisToUpload.forEach((uri, index) => {
          uploadedUrlsRef.current.set(uri, upload.urls[index]);
        });
      }

      // Ordre des photos conservé tel qu'affiché
      const finalImageUrls = imageUris.map((uri) =>
        isRemote(uri) ? uri : (uploadedUrlsRef.current.get(uri) as string),
      );

      const body = JSON.stringify({
        name: name.trim(),
        description: description.trim(),
        price: parseFloat(price),
        cuisine_type: cuisineType,
        is_available: isAvailable,
        image_urls: finalImageUrls,
      });

      const response = isEditing
        ? await apiFetch(`/traiteur/dishes/${encodeURIComponent(String(params.id))}`, {
            method: "PATCH",
            body,
          })
        : await apiFetch("/traiteur/dishes", {
            method: "POST",
            body,
          });

      const data = await response.json();
      if (!response.ok) {
        setError(
          getApiErrorMessage(
            data,
            isEditing
              ? "Erreur lors de la modification du plat."
              : "Erreur lors de l'ajout du plat.",
          ),
        );
        return;
      }

      // Le bouton reste désactivé jusqu'à la redirection, faite depuis la pop-up de confirmation :
      // aucun second envoi possible
      succeeded = true;
      setShowSuccessModal(true);
    } catch (err) {
      console.error("Erreur enregistrement plat:", err);
      setError(getErrorMessage(err, "Erreur lors de l'enregistrement du plat."));
    } finally {
      if (!succeeded) {
        submittingRef.current = false;
        setSaving(false);
      }
    }
  };

  return (
    <View style={styles.topGreenWrapper}>
      <SafeAreaView style={styles.container} edges={["top"]}>
        <StatusBar barStyle="light-content" />

        {/* ── HEADER FOREST GREEN (#0B3B24) ── */}
        <View style={styles.headerHero}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.push("/profil/traiteur")}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
            <Text style={styles.backBtnText}>Carte & Plats</Text>
          </TouchableOpacity>

          <Text style={styles.headerTitle}>
            {isEditing ? "Modifier le Plat" : "Nouveau Plat"}
          </Text>
          <Text style={styles.headerSubtitle}>
            {isEditing
              ? "Ajustez les recettes, visuels ou prix de votre plat."
              : "Enrichissez votre carte avec de délicieuses recettes traditionnelles."}
          </Text>
        </View>

        {/* ── FORMULAIRE SCROLLABLE (#F8FAFC) ── */}
        <AppKeyboardScrollView
          style={styles.mainScrollView}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 140 }]}
          extraScrollHeight={140}
        >
          <View style={styles.formCard}>
            {/* 1. Photos du plat */}
            <View style={styles.fieldGroup}>
              <View style={styles.fieldHeaderRow}>
                <Text style={styles.fieldLabel}>Photos du plat *</Text>
                <Text style={styles.fieldHint}>
                  {imageUris.length}/{MAX_IMAGES_PER_UPLOAD} sélectionnée(s)
                </Text>
              </View>

              <TouchableOpacity
                style={styles.dropZone}
                onPress={pickImages}
                activeOpacity={0.8}
              >
                <View style={styles.dropZoneIconCircle}>
                  <Ionicons name="camera-outline" size={26} color="#0B3B24" />
                </View>
                <Text style={styles.dropZoneTitle}>
                  Ajouter des photos du plat
                </Text>
                <Text style={styles.dropZoneSubtext}>
                  Photos nettes et appétissantes (PNG, JPG, WEBP, 20 Mo max)
                </Text>
              </TouchableOpacity>

              {/* Thumbnails list */}
              {imageUris.length > 0 && (
                <View style={styles.imageGrid}>
                  {imageUris.map((uri, index) => (
                    <View key={index} style={styles.thumbnailWrapper}>
                      <Image source={{ uri }} style={styles.thumbnailImage} />
                      <TouchableOpacity
                        style={styles.removeImageBadge}
                        onPress={() => removeImage(index)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="close" size={12} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* 2. Nom du plat */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Nom du plat *</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex : Thiéboudienne Rouge Penda Mbaye, Ndolé..."
                placeholderTextColor="#94A3B8"
                value={name}
                onChangeText={setName}
              />
            </View>

            {/* 3. Spécialité culinaire */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Spécialité culinaire *</Text>
              <View style={styles.cuisineGridContainer}>
                {CUISINES.map((c) => {
                  const active = cuisineType === c;
                  return (
                    <TouchableOpacity
                      key={c}
                      style={[
                        styles.cuisineChipPill,
                        active && styles.cuisineChipPillActive,
                      ]}
                      onPress={() => setCuisineType(c)}
                      activeOpacity={0.8}
                    >
                      {active && (
                        <Ionicons
                          name="checkmark"
                          size={14}
                          color="#FFFFFF"
                          style={{ marginRight: 2 }}
                        />
                      )}
                      <Text
                        style={[
                          styles.cuisineChipText,
                          active && styles.cuisineChipTextActive,
                        ]}
                      >
                        {c}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* 4. Description détaillée */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Description détaillée</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Ingrédients clés, garnitures, épices, nombre de portions ou allergènes..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                value={description}
                onChangeText={setDescription}
              />
            </View>

            {/* 5. Prix en € */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Prix de la portion (€) *</Text>
              <View style={styles.inputWithIconRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder="Ex : 14.50"
                  placeholderTextColor="#94A3B8"
                  keyboardType="decimal-pad"
                  value={price}
                  onChangeText={setPrice}
                />
                <View style={styles.currencyBadge}>
                  <Text style={styles.currencyBadgeText}>€ EUR</Text>
                </View>
              </View>
            </View>

            {/* 6. Disponibilité immédiate */}
            <View style={styles.availabilityCard}>
              <View style={styles.availabilityTextGroup}>
                <Text style={styles.availabilityTitle}>
                  Disponible à la commande
                </Text>
                <Text style={styles.availabilitySub}>
                  Afficher ce plat immédiatement commandable sur Dabari
                </Text>
              </View>
              <Switch
                value={isAvailable}
                onValueChange={setIsAvailable}
                trackColor={{ false: "#CBD5E1", true: "#86EFAC" }}
                thumbColor={isAvailable ? "#15803D" : "#94A3B8"}
              />
            </View>

            {/* Message d'erreur */}
            {Boolean(error) && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}


            {/* Bouton de validation */}
            <TouchableOpacity
              style={[styles.submitBtn, saving && styles.submitBtnDisabled]}
              onPress={handleSubmit}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <View style={styles.savingRow}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.submitBtnText}>Enregistrement en cours...</Text>
                </View>
              ) : (
                <View style={styles.savingRow}>
                  <Ionicons
                    name={isEditing ? "save-outline" : "add-circle-outline"}
                    size={20}
                    color="#FFFFFF"
                  />
                  <Text style={styles.submitBtnText}>
                    {isEditing
                      ? "Enregistrer les modifications"
                      : "Ajouter ce plat au menu"}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </AppKeyboardScrollView>
      </SafeAreaView>

      {/* Pop-up de confirmation d'enregistrement du plat */}
      <OrderEditModal
        visible={showSuccessModal}
        type="success"
        service="plat"
        title={isEditing ? "Plat mis à jour !" : "Plat ajouté !"}
        subtitle={
          isEditing
            ? "Les modifications de votre plat ont bien été enregistrées."
            : "Votre plat a été ajouté à votre carte. Les clients peuvent le voir sur votre page."
        }
        detailsTitle="VOTRE PLAT"
        details={[
          { icon: "fast-food-outline", label: "Plat", value: name.trim(), isHighlight: true },
          { icon: "pricetag-outline", label: "Prix", value: `${price.trim().replace(".", ",")} €` },
          {
            icon: isAvailable ? "checkmark-circle-outline" : "pause-circle-outline",
            label: "Disponibilité",
            value: isAvailable ? "Disponible à la commande" : "Masqué pour le moment",
          },
        ]}
        confirmLabel="Voir ma carte"
        onConfirm={goToMenu}
        onCancel={goToMenu}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topGreenWrapper: {
    flex: 1,
    backgroundColor: "#0B3B24",
  },
  container: {
    flex: 1,
    backgroundColor: "#0B3B24",
  },

  /* Header Hero */
  headerHero: {
    backgroundColor: "#0B3B24",
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 20,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    alignSelf: "flex-start",
    marginBottom: 12,
  },
  backBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 13,
    color: "rgba(255, 255, 255, 0.75)",
    marginTop: 4,
    lineHeight: 18,
  },

  /* Scrollable Form */
  mainScrollView: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  formCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
    gap: 18,
  },

  /* Fields */
  fieldGroup: {
    gap: 6,
  },
  fieldHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: "#334155",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  fieldHint: {
    fontSize: 11,
    fontWeight: "600",
    color: "#94A3B8",
  },

  /* Drop Zone */
  dropZone: {
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8FAFC",
    gap: 6,
  },
  dropZoneIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#ECFDF5",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  dropZoneTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0B3B24",
  },
  dropZoneSubtext: {
    fontSize: 11,
    color: "#94A3B8",
    textAlign: "center",
  },

  /* Image Grid */
  imageGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 8,
  },
  thumbnailWrapper: {
    position: "relative",
    width: 76,
    height: 76,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  thumbnailImage: {
    width: "100%",
    height: "100%",
  },
  removeImageBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },

  /* Text Inputs */
  input: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  textArea: {
    minHeight: 80,
    paddingTop: 12,
  },
  inputWithIconRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  currencyBadge: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: "center",
  },
  currencyBadgeText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#475569",
  },

  /* Cuisine Chips */
  cuisineGridContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 2,
  },
  cuisineChipPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  cuisineChipPillActive: {
    backgroundColor: "#0B3B24",
    borderColor: "#0B3B24",
  },
  cuisineChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
  },
  cuisineChipTextActive: {
    color: "#FFFFFF",
  },

  /* Availability Card */
  availabilityCard: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  availabilityTextGroup: {
    flex: 1,
  },
  availabilityTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
  },
  availabilitySub: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },

  /* Feedback */
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FCA5A5",
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },

  /* Submit Button */
  submitBtn: {
    backgroundColor: "#1D6B45",
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#1D6B45",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
    marginTop: 4,
  },
  submitBtnDisabled: {
    opacity: 0.65,
  },
  savingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#FFFFFF",
  },
});
