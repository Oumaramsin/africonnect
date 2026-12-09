import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { apiFetch } from "../../utils/api";
import { CUISINES, ZONES } from "../../utils/constants";

// Sélecteur de date natif (absent sur le web : on retombe alors sur une saisie AAAA-MM-JJ)
let DateTimePicker: any = null;
if (Platform.OS !== "web") {
  try {
    DateTimePicker = require("@react-native-community/datetimepicker").default;
  } catch {
    DateTimePicker = null;
  }
}

/* ──────────────────────────────────────────────
   Types partagés avec l'écran d'administration
   ────────────────────────────────────────────── */

export type AdminUser = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
};

type Theme = {
  main: string; // pastilles, bouton principal, puces actives
  pale: string; // fond de l'aperçu et de la case à cocher
  paleBorder: string; // bordure de l'aperçu
  dark: string; // texte fort sur fond pâle
};

const GREEN: Theme = {
  main: "#1D6B45",
  pale: "#EEF6F1",
  paleBorder: "#CFE3D7",
  dark: "#0B3B24",
};

// Or GP : cohérent avec les boutons « Créer » et les badges de l'onglet GP
const GOLD: Theme = {
  main: "#D4870A",
  pale: "#FDF6EA",
  paleBorder: "#F2DCB5",
  dark: "#7A4E05",
};

const PLACEHOLDER = "#94A3B8";

/* ──────────────────────────────────────────────
   Utilitaires
   ────────────────────────────────────────────── */

// Date locale au format AAAA-MM-JJ (évite le décalage UTC de toISOString)
const toDateString = (d: Date) => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Convertit « AAAA-MM-JJ » en Date locale ; null si la chaîne est invalide
const parseDate = (value: string): Date | null => {
  if (!ISO_DATE.test(value)) return null;
  const [y, m, d] = value.split("-").map((p) => parseInt(p, 10));
  const date = new Date(y, m - 1, d);
  // Rejette les dates impossibles (ex. 2026-02-31)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return null;
  }
  return date;
};

const formatDateFr = (value: string, withWeekday = false) => {
  const date = parseDate(value);
  if (!date) return value;
  return date.toLocaleDateString("fr-FR", {
    ...(withWeekday ? { weekday: "short" as const } : {}),
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

// Nombre saisi avec virgule ou point ; NaN si la saisie n'est pas un nombre
const parseDecimal = (value: string) => {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
  return parseFloat(normalized);
};

const formatNumberFr = (n: number) =>
  String(Math.round(n * 100) / 100).replace(".", ",");

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "?";

type Errors = Record<string, string | undefined>;
const hasErrors = (errors: Errors) => Object.values(errors).some(Boolean);

// Lit le message d'erreur renvoyé par l'API (champ « error » ou « message »)
const readApiError = async (response: Response, fallback: string) => {
  try {
    const data = await response.json();
    return { data, message: data?.error || data?.message || fallback };
  } catch {
    return { data: null, message: fallback };
  }
};

/* ──────────────────────────────────────────────
   Briques d'interface
   ────────────────────────────────────────────── */

function FormHeader({
  title,
  subtitle,
  onClose,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
}) {
  return (
    <View style={styles.header}>
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle}>{title}</Text>
        <Text style={styles.headerSubtitle}>{subtitle}</Text>
      </View>
      <TouchableOpacity
        style={styles.closeBtn}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Fermer et revenir à la liste"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="close" size={20} color="#475569" />
      </TouchableOpacity>
    </View>
  );
}

function FormSection({
  number,
  title,
  help,
  theme,
  first,
  children,
}: {
  number: number;
  title: string;
  help?: string;
  theme: Theme;
  first?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.section, !first && styles.sectionDivider]}>
      <View style={styles.sectionHeader}>
        <View style={[styles.sectionBadge, { backgroundColor: theme.main }]}>
          <Text style={styles.sectionBadgeText}>{number}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {Boolean(help) && <Text style={styles.sectionHelp}>{help}</Text>}
        </View>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function Field({
  label,
  optional,
  error,
  hint,
  style,
  children,
}: {
  label: string;
  optional?: boolean;
  error?: string;
  hint?: string;
  style?: object;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.field, style]}>
      <Text style={styles.label}>
        {label}
        {optional && <Text style={styles.labelOptional}> (facultatif)</Text>}
      </Text>
      {children}
      {Boolean(error) ? (
        <Text style={styles.fieldError}>{error}</Text>
      ) : Boolean(hint) ? (
        <Text style={styles.fieldHint}>{hint}</Text>
      ) : null}
    </View>
  );
}

function Input({ error, style, ...props }: TextInputProps & { error?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={PLACEHOLDER}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      style={[
        styles.input,
        props.multiline && styles.inputMultiline,
        focused && styles.inputFocused,
        Boolean(error) && styles.inputError,
        style,
      ]}
    />
  );
}

function Chip({
  label,
  active,
  onPress,
  theme,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  theme: Theme;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: active }}
      style={[
        styles.chip,
        active && { backgroundColor: theme.main, borderColor: theme.main },
      ]}
    >
      {active && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function CheckOption({
  checked,
  onToggle,
  title,
  help,
  theme,
}: {
  checked: boolean;
  onToggle: () => void;
  title: string;
  help?: string;
  theme: Theme;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={[
        styles.checkOption,
        checked
          ? { backgroundColor: theme.pale, borderColor: theme.main }
          : styles.checkOptionOff,
      ]}
    >
      <View
        style={[
          styles.checkBox,
          checked && { backgroundColor: theme.main, borderColor: theme.main },
        ]}
      >
        {checked && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.checkTitle}>{title}</Text>
        {Boolean(help) && <Text style={styles.checkHelp}>{help}</Text>}
      </View>
    </TouchableOpacity>
  );
}

function PreviewCard({
  title,
  theme,
  children,
}: {
  title: string;
  theme: Theme;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.preview, { backgroundColor: theme.pale, borderColor: theme.paleBorder }]}>
      <View style={styles.previewHeader}>
        <Ionicons name="eye-outline" size={14} color={theme.dark} />
        <Text style={[styles.previewLabel, { color: theme.dark }]}>{title}</Text>
      </View>
      <View style={styles.previewInner}>{children}</View>
    </View>
  );
}

function FormFooter({
  apiError,
  showSummary,
  submitting,
  submitLabel,
  onCancel,
  onSubmit,
  theme,
}: {
  apiError: string | null;
  showSummary: boolean;
  submitting: boolean;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: () => void;
  theme: Theme;
}) {
  return (
    <View style={styles.footer}>
      {Boolean(apiError) && (
        <View style={styles.apiError}>
          <Ionicons name="alert-circle" size={18} color="#B91C1C" />
          <Text style={styles.apiErrorText}>{apiError}</Text>
        </View>
      )}
      {showSummary && !apiError && (
        <Text style={styles.summaryError}>
          Certains champs sont à compléter : ils sont signalés en rouge plus haut.
        </Text>
      )}
      <View style={styles.footerButtons}>
        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={onCancel}
          disabled={submitting}
          activeOpacity={0.8}
        >
          <Text style={styles.cancelBtnText}>Annuler</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.submitBtn,
            { backgroundColor: theme.main },
            submitting && styles.submitBtnDisabled,
          ]}
          onPress={onSubmit}
          disabled={submitting}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityState={{ disabled: submitting, busy: submitting }}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.submitBtnText}>{submitLabel}</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

/* ──────────────────────────────────────────────
   Choix du compte : carte du compte choisi + modale avec recherche
   ────────────────────────────────────────────── */

function UserPickerField({
  users,
  selected,
  onSelect,
  pickerTitle,
  emptyLabel,
  unavailableIds,
  unavailableLabel,
  error,
  theme,
}: {
  users: AdminUser[];
  selected: AdminUser | undefined;
  onSelect: (user: AdminUser) => void;
  pickerTitle: string;
  emptyLabel: string;
  unavailableIds?: Set<string>;
  unavailableLabel?: string;
  error?: string;
  theme: Theme;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? users.filter(
          (u) =>
            u.full_name.toLowerCase().includes(q) ||
            (u.phone || "").toLowerCase().includes(q) ||
            (u.email || "").toLowerCase().includes(q),
        )
      : users;
    // Les comptes indisponibles sont listés en dernier
    if (!unavailableIds) return list;
    return [...list].sort(
      (a, b) => Number(unavailableIds.has(a.id)) - Number(unavailableIds.has(b.id)),
    );
  }, [users, query, unavailableIds]);

  const openPicker = () => {
    setQuery("");
    setOpen(true);
  };

  return (
    <>
      {selected ? (
        <View style={[styles.userCard, Boolean(error) && styles.inputError]}>
          <View style={[styles.avatar, { backgroundColor: theme.pale }]}>
            <Text style={[styles.avatarText, { color: theme.dark }]}>
              {initials(selected.full_name)}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.userName} numberOfLines={1}>
              {selected.full_name}
            </Text>
            <Text style={styles.userSub} numberOfLines={1}>
              {selected.phone || selected.email || "Pas de contact"}
            </Text>
          </View>
          <TouchableOpacity style={styles.changeBtn} onPress={openPicker} activeOpacity={0.8}>
            <Text style={[styles.changeBtnText, { color: theme.main }]}>Changer</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          style={[styles.choosePlaceholder, Boolean(error) && styles.inputError]}
          onPress={openPicker}
          activeOpacity={0.8}
        >
          <Ionicons name="person-add-outline" size={18} color={theme.main} />
          <Text style={[styles.choosePlaceholderText, { color: theme.main }]}>{emptyLabel}</Text>
        </TouchableOpacity>
      )}
      {Boolean(error) && <Text style={styles.fieldError}>{error}</Text>}

      <Modal
        transparent
        animationType="fade"
        visible={open}
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.pickerCard}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>{pickerTitle}</Text>
              <TouchableOpacity
                onPress={() => setOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Fermer"
              >
                <Ionicons name="close" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={styles.pickerSearch}>
              <Ionicons name="search" size={16} color={PLACEHOLDER} />
              <TextInput
                style={styles.pickerSearchInput}
                placeholder="Nom, téléphone ou email"
                placeholderTextColor={PLACEHOLDER}
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
                autoCapitalize="none"
              />
              {Boolean(query) && (
                <TouchableOpacity
                  onPress={() => setQuery("")}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close-circle" size={16} color={PLACEHOLDER} />
                </TouchableOpacity>
              )}
            </View>

            <FlatList
              data={filtered}
              keyExtractor={(u) => u.id}
              style={{ maxHeight: 360 }}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <Text style={styles.pickerEmpty}>Aucun compte ne correspond.</Text>
              }
              renderItem={({ item }) => {
                const unavailable = Boolean(unavailableIds?.has(item.id));
                const isSelected = selected?.id === item.id;
                return (
                  <TouchableOpacity
                    style={[styles.pickerItem, unavailable && styles.pickerItemDisabled]}
                    disabled={unavailable}
                    activeOpacity={0.7}
                    onPress={() => {
                      onSelect(item);
                      setOpen(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pickerItemName}>{item.full_name}</Text>
                      <Text style={styles.pickerItemSub}>
                        {unavailable
                          ? unavailableLabel
                          : item.phone || item.email || "Pas de contact"}
                      </Text>
                    </View>
                    {isSelected ? (
                      <Ionicons name="checkmark-circle" size={18} color={theme.main} />
                    ) : !unavailable ? (
                      <Ionicons name="chevron-forward" size={14} color="#CBD5E1" />
                    ) : null}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

/* ──────────────────────────────────────────────
   Champ date : sélecteur natif, ou saisie AAAA-MM-JJ en secours
   ────────────────────────────────────────────── */

function DateField({
  label,
  optional,
  value,
  onChange,
  minimumDate,
  error,
  theme,
}: {
  label: string;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  minimumDate: Date;
  error?: string;
  theme: Theme;
}) {
  const [open, setOpen] = useState(false);
  const current = parseDate(value) ?? minimumDate;

  if (!DateTimePicker) {
    return (
      <Field label={label} optional={optional} error={error}>
        <Input
          placeholder="AAAA-MM-JJ (ex. 2027-01-20)"
          value={value}
          onChangeText={onChange}
          maxLength={10}
          error={error}
        />
      </Field>
    );
  }

  const handleValueChange = (_event: unknown, selected?: Date) => {
    if (Platform.OS === "android") setOpen(false);
    if (selected) onChange(toDateString(selected));
  };

  return (
    <Field label={label} optional={optional} error={error}>
      <View style={styles.dateRow}>
        <TouchableOpacity
          style={[styles.input, styles.dateBtn, Boolean(error) && styles.inputError]}
          onPress={() => setOpen(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="calendar-outline" size={17} color={theme.main} />
          <Text style={[styles.dateBtnText, !value && { color: PLACEHOLDER }]}>
            {value ? formatDateFr(value, true) : "Choisir une date"}
          </Text>
        </TouchableOpacity>
        {optional && Boolean(value) && (
          <TouchableOpacity
            style={styles.dateClear}
            onPress={() => onChange("")}
            accessibilityLabel={`Effacer : ${label}`}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="close-circle" size={20} color={PLACEHOLDER} />
          </TouchableOpacity>
        )}
      </View>

      {Platform.OS === "ios" ? (
        <Modal
          visible={open}
          transparent
          animationType="fade"
          onRequestClose={() => setOpen(false)}
        >
          <View style={styles.dateModalBackdrop}>
            <View style={styles.dateModalCard}>
              <View style={styles.dateModalHeader}>
                <Text style={styles.dateModalTitle}>{label}</Text>
                <TouchableOpacity onPress={() => setOpen(false)}>
                  <Text style={[styles.dateModalConfirm, { color: theme.main }]}>Valider</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={current}
                mode="date"
                display="spinner"
                locale="fr-FR"
                minimumDate={minimumDate}
                onValueChange={handleValueChange}
                onDismiss={() => setOpen(false)}
                textColor="#0F172A"
              />
            </View>
          </View>
        </Modal>
      ) : (
        open && (
          <DateTimePicker
            value={current}
            mode="date"
            display="default"
            minimumDate={minimumDate}
            onValueChange={handleValueChange}
            onDismiss={() => setOpen(false)}
          />
        )
      )}
    </Field>
  );
}

/* ══════════════════════════════════════════════
   FORMULAIRE « NOUVEAU TRAITEUR »
   ══════════════════════════════════════════════ */

const EMPTY_TRAITEUR = {
  userId: "",
  name: "",
  bio: "",
  cuisines: [] as string[],
  zones: [] as string[],
  sameWhatsapp: true,
  whatsapp: "",
  isActive: true,
};

export function NewTraiteurForm({
  users,
  unavailableUserIds,
  onCancel,
  onCreated,
}: {
  users: AdminUser[];
  /** Comptes qui ont déjà un atelier traiteur */
  unavailableUserIds: string[];
  onCancel: () => void;
  onCreated: (traiteur: any) => void;
}) {
  const theme = GREEN;
  const [form, setForm] = useState(EMPTY_TRAITEUR);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const sendingRef = useRef(false);

  const unavailable = useMemo(() => new Set(unavailableUserIds), [unavailableUserIds]);
  const selectedUser = users.find((u) => u.id === form.userId);
  const accountPhone = selectedUser?.phone?.trim() || "";
  const usesAccountPhone = Boolean(accountPhone) && form.sameWhatsapp;
  const whatsappValue = usesAccountPhone ? accountPhone : form.whatsapp.trim();

  const update = <K extends keyof typeof EMPTY_TRAITEUR>(
    key: K,
    value: (typeof EMPTY_TRAITEUR)[K],
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggleIn = (key: "cuisines" | "zones", value: string) =>
    setForm((prev) => ({
      ...prev,
      [key]: prev[key].includes(value)
        ? prev[key].filter((v) => v !== value)
        : [...prev[key], value],
    }));

  // Mêmes règles que le serveur (POST /admin)
  const errors: Errors = useMemo(() => {
    const e: Errors = {};
    if (!form.userId) e.user = "Choisissez le compte du traiteur.";
    else if (unavailable.has(form.userId)) e.user = "Ce compte a déjà un atelier traiteur.";
    if (!form.name.trim()) e.name = "Indiquez le nom de l'atelier.";
    else if (form.name.trim().length > 100) e.name = "100 caractères maximum.";
    if (!form.bio.trim()) e.bio = "Présentez l'atelier en quelques phrases.";
    else if (form.bio.trim().length > 2000) e.bio = "2000 caractères maximum.";
    if (form.cuisines.length === 0) e.cuisines = "Choisissez au moins une cuisine.";
    if (whatsappValue.length > 30) {
      e.whatsapp = usesAccountPhone
        ? "Le numéro du compte est trop long pour WhatsApp (30 caractères maximum) : décochez et saisissez-le."
        : "30 caractères maximum.";
    }
    return e;
  }, [form, unavailable, whatsappValue, usesAccountPhone]);

  const shown = (key: string) => (attempted ? errors[key] : undefined);

  const handleSubmit = async () => {
    // Verrou synchrone : deux appuis rapprochés n'envoient qu'une requête
    if (sendingRef.current) return;
    setAttempted(true);
    setApiError(null);
    if (hasErrors(errors)) return;

    sendingRef.current = true;
    setSubmitting(true);
    try {
      const response = await apiFetch("/admin", {
        method: "POST",
        body: JSON.stringify({
          user_id: form.userId,
          name: form.name.trim(),
          bio: form.bio.trim(),
          cuisine_type: form.cuisines,
          delivery_zones: form.zones,
          whatsapp: whatsappValue || null,
          is_active: form.isActive,
        }),
      });
      const { data, message } = await readApiError(
        response,
        "Erreur lors de la création du traiteur.",
      );
      if (!response.ok || !data?.data?.traiteur) {
        setApiError(message);
        return;
      }
      // Réinitialisation complète avant de revenir à la liste
      setForm(EMPTY_TRAITEUR);
      setAttempted(false);
      onCreated(data.data.traiteur);
    } catch (err: any) {
      setApiError(err?.message || "Impossible de contacter le serveur.");
    } finally {
      sendingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.card}>
      <FormHeader
        title="Nouveau traiteur"
        subtitle="Quelques informations, et l'atelier est en ligne. Ses plats s'ajoutent ensuite depuis son espace."
        onClose={onCancel}
      />

      <FormSection
        number={1}
        first
        title="Le compte"
        help="Le compte qui gérera l'atelier. S'il n'existe pas encore, créez-le d'abord dans l'onglet Comptes."
        theme={theme}
      >
        <UserPickerField
          users={users}
          selected={selectedUser}
          onSelect={(u) => setForm((prev) => ({ ...prev, userId: u.id, sameWhatsapp: true }))}
          pickerTitle="Choisir le compte du traiteur"
          emptyLabel="Choisir un compte"
          unavailableIds={unavailable}
          unavailableLabel="A déjà un atelier traiteur"
          error={shown("user")}
          theme={theme}
        />
      </FormSection>

      <FormSection number={2} title="L'atelier" theme={theme}>
        <Field label="Nom de l'atelier" error={shown("name")}>
          <Input
            placeholder="Ex. Les Délices de Dakar"
            value={form.name}
            onChangeText={(v) => update("name", v)}
            maxLength={100}
            error={shown("name")}
          />
        </Field>
        <Field
          label="Présentation"
          error={shown("bio")}
          hint={`${form.bio.length}/2000 caractères`}
        >
          <Input
            placeholder="Ex. Cuisine sénégalaise familiale, thiéboudienne et yassa préparés chaque week-end à Saint-Denis."
            value={form.bio}
            onChangeText={(v) => update("bio", v)}
            multiline
            maxLength={2000}
            textAlignVertical="top"
            error={shown("bio")}
          />
        </Field>
      </FormSection>

      <FormSection
        number={3}
        title="Cuisines et livraison"
        help="Touchez les puces pour les sélectionner."
        theme={theme}
      >
        <Field label="Cuisines proposées" error={shown("cuisines")}>
          <View style={styles.chipsWrap}>
            {CUISINES.map((c) => (
              <Chip
                key={c}
                label={c}
                active={form.cuisines.includes(c)}
                onPress={() => toggleIn("cuisines", c)}
                theme={theme}
              />
            ))}
          </View>
        </Field>
        <Field label="Zones de livraison" optional>
          <View style={styles.chipsWrap}>
            {ZONES.map((z) => (
              <Chip
                key={z}
                label={z}
                active={form.zones.includes(z)}
                onPress={() => toggleIn("zones", z)}
                theme={theme}
              />
            ))}
          </View>
        </Field>
      </FormSection>

      <FormSection number={4} title="Contact" theme={theme}>
        {Boolean(accountPhone) && (
          <CheckOption
            checked={form.sameWhatsapp}
            onToggle={() => update("sameWhatsapp", !form.sameWhatsapp)}
            title={`Le même numéro pour WhatsApp (${accountPhone})`}
            help="Décochez si les acheteurs doivent écrire à un autre numéro."
            theme={theme}
          />
        )}
        {usesAccountPhone ? (
          Boolean(shown("whatsapp")) && (
            <Text style={styles.fieldError}>{shown("whatsapp")}</Text>
          )
        ) : (
          <Field label="Numéro WhatsApp" optional error={shown("whatsapp")}>
            <Input
              placeholder="Ex. +33 6 12 34 56 78"
              keyboardType="phone-pad"
              value={form.whatsapp}
              onChangeText={(v) => update("whatsapp", v)}
              maxLength={30}
              error={shown("whatsapp")}
            />
          </Field>
        )}
      </FormSection>

      <FormSection number={5} title="Publication" theme={theme}>
        <CheckOption
          checked={form.isActive}
          onToggle={() => update("isActive", !form.isActive)}
          title="Publier tout de suite"
          help="L'atelier n'apparaît dans la liste publique qu'à partir de son premier plat disponible."
          theme={theme}
        />
      </FormSection>

      <PreviewCard title="Sa carte dans la liste des traiteurs" theme={theme}>
        <View style={styles.previewRow}>
          <View style={[styles.previewIcon, { backgroundColor: theme.pale }]}>
            <Ionicons name="restaurant-outline" size={18} color={theme.main} />
          </View>
          <View style={{ flex: 1 }}>
            <Text
              style={[styles.previewTitle, !form.name.trim() && styles.previewPlaceholder]}
              numberOfLines={1}
            >
              {form.name.trim() || "Nom de l'atelier"}
            </Text>
            <Text style={styles.previewSub}>Aucun plat pour l'instant</Text>
          </View>
        </View>
        {form.cuisines.length > 0 ? (
          <View style={styles.previewChips}>
            {form.cuisines.map((c) => (
              <View key={c} style={[styles.previewChip, { backgroundColor: theme.pale }]}>
                <Text style={[styles.previewChipText, { color: theme.dark }]}>{c}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.previewSub, styles.previewPlaceholder]}>Cuisines</Text>
        )}
        <View style={styles.previewLine}>
          <Ionicons name="location-outline" size={13} color="#64748B" />
          <Text style={styles.previewSub} numberOfLines={2}>
            {form.zones.length > 0 ? form.zones.join(", ") : "Zones de livraison non précisées"}
          </Text>
        </View>
      </PreviewCard>

      <FormFooter
        apiError={apiError}
        showSummary={attempted && hasErrors(errors)}
        submitting={submitting}
        submitLabel="Créer le traiteur"
        onCancel={onCancel}
        onSubmit={handleSubmit}
        theme={theme}
      />
    </View>
  );
}

/* ══════════════════════════════════════════════
   FORMULAIRE « NOUVELLE ANNONCE GP »
   ══════════════════════════════════════════════ */

const EMPTY_GP = {
  userId: "",
  departureCity: "",
  departureCountry: "France",
  arrivalCity: "",
  arrivalCountry: "Sénégal",
  departureDate: "",
  arrivalDate: "",
  availableKg: "",
  pricePerKg: "",
  pickupAddress: "",
  dropoffAddress: "",
  description: "",
  isActive: true,
};

export function NewGpForm({
  users,
  onCancel,
  onCreated,
}: {
  users: AdminUser[];
  onCancel: () => void;
  onCreated: (gp: any) => void;
}) {
  const theme = GOLD;
  const [form, setForm] = useState(EMPTY_GP);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const sendingRef = useRef(false);

  const selectedUser = users.find((u) => u.id === form.userId);

  // Aujourd'hui à minuit : borne basse de la date de départ
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayStr = toDateString(today);

  const update = <K extends keyof typeof EMPTY_GP>(key: K, value: (typeof EMPTY_GP)[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // Changer la date de départ efface une date d'arrivée devenue antérieure
  const setDepartureDate = (value: string) =>
    setForm((prev) => ({
      ...prev,
      departureDate: value,
      arrivalDate:
        prev.arrivalDate && ISO_DATE.test(value) && prev.arrivalDate < value
          ? ""
          : prev.arrivalDate,
    }));

  const kg = parseDecimal(form.availableKg);
  const price = parseDecimal(form.pricePerKg);

  // Mêmes règles que le serveur (POST /admin/gp)
  const errors: Errors = useMemo(() => {
    const e: Errors = {};
    if (!form.userId) e.user = "Choisissez le voyageur.";

    const text = (value: string, key: string, empty: string, max: number) => {
      if (!value.trim()) e[key] = empty;
      else if (value.trim().length > max) e[key] = `${max} caractères maximum.`;
    };
    text(form.departureCity, "departureCity", "Indiquez la ville de départ.", 100);
    text(form.departureCountry, "departureCountry", "Indiquez le pays de départ.", 100);
    text(form.arrivalCity, "arrivalCity", "Indiquez la ville d'arrivée.", 100);
    text(form.arrivalCountry, "arrivalCountry", "Indiquez le pays d'arrivée.", 100);
    if (
      !e.departureCountry &&
      !e.arrivalCountry &&
      form.departureCountry.trim().toLowerCase() === form.arrivalCountry.trim().toLowerCase()
    ) {
      e.arrivalCountry = "Le pays d'arrivée doit être différent du pays de départ.";
    }

    if (!form.departureDate) e.departureDate = "Choisissez la date de départ.";
    else if (!parseDate(form.departureDate)) e.departureDate = "Format attendu : AAAA-MM-JJ.";
    else if (form.departureDate < todayStr)
      e.departureDate = "La date de départ ne peut pas être passée.";

    if (form.arrivalDate) {
      if (!parseDate(form.arrivalDate)) e.arrivalDate = "Format attendu : AAAA-MM-JJ.";
      else if (!e.departureDate && form.arrivalDate < form.departureDate)
        e.arrivalDate = "L'arrivée ne peut pas précéder le départ.";
    }

    if (!form.availableKg.trim()) e.availableKg = "Indiquez les kilos disponibles.";
    else if (isNaN(kg) || kg <= 0) e.availableKg = "Un nombre supérieur à 0 (ex. 23 ou 12,5).";
    else if (kg > 1000) e.availableKg = "1 000 kg maximum.";

    if (!form.pricePerKg.trim()) e.pricePerKg = "Indiquez le prix au kilo.";
    else if (isNaN(price) || price <= 0) e.pricePerKg = "Un montant supérieur à 0 (ex. 8 ou 7,5).";
    else if (price > 10000) e.pricePerKg = "10 000 € maximum.";

    if (form.pickupAddress.trim().length > 300) e.pickupAddress = "300 caractères maximum.";
    if (form.dropoffAddress.trim().length > 300) e.dropoffAddress = "300 caractères maximum.";
    if (form.description.trim().length > 2000) e.description = "2000 caractères maximum.";
    return e;
  }, [form, kg, price, todayStr]);

  const shown = (key: string) => (attempted ? errors[key] : undefined);

  const handleSubmit = async () => {
    // Verrou synchrone : deux appuis rapprochés n'envoient qu'une requête
    if (sendingRef.current) return;
    setAttempted(true);
    setApiError(null);
    if (hasErrors(errors)) return;

    sendingRef.current = true;
    setSubmitting(true);
    try {
      const response = await apiFetch("/admin/gp", {
        method: "POST",
        body: JSON.stringify({
          user_id: form.userId,
          departure_city: form.departureCity.trim(),
          departure_country: form.departureCountry.trim(),
          arrival_city: form.arrivalCity.trim(),
          arrival_country: form.arrivalCountry.trim(),
          departure_date: form.departureDate,
          arrival_date: form.arrivalDate || null,
          available_kg: kg,
          price_per_kg: price,
          pickup_address: form.pickupAddress.trim() || null,
          dropoff_address: form.dropoffAddress.trim() || null,
          description: form.description.trim() || null,
          is_active: form.isActive,
        }),
      });
      const { data, message } = await readApiError(response, "Erreur lors de la création de l'annonce GP.");
      if (!response.ok || !data?.data?.gp) {
        setApiError(message);
        return;
      }
      // Réinitialisation complète avant de revenir à la liste
      setForm(EMPTY_GP);
      setAttempted(false);
      onCreated(data.data.gp);
    } catch (err: any) {
      setApiError(err?.message || "Impossible de contacter le serveur.");
    } finally {
      sendingRef.current = false;
      setSubmitting(false);
    }
  };

  const departureMin = today;
  const arrivalMin = parseDate(form.departureDate) ?? today;
  const routeFrom = form.departureCity.trim() || "Départ";
  const routeTo = form.arrivalCity.trim() || "Arrivée";

  return (
    <View style={styles.card}>
      <FormHeader
        title="Nouvelle annonce GP"
        subtitle="Le trajet, la date et les kilos : l'annonce apparaît aussitôt dans la liste GP."
        onClose={onCancel}
      />

      <FormSection
        number={1}
        first
        title="Le voyageur"
        help="Le compte qui transporte les colis. S'il n'existe pas encore, créez-le d'abord dans l'onglet Comptes."
        theme={theme}
      >
        <UserPickerField
          users={users}
          selected={selectedUser}
          onSelect={(u) => update("userId", u.id)}
          pickerTitle="Choisir le voyageur"
          emptyLabel="Choisir un compte"
          error={shown("user")}
          theme={theme}
        />
      </FormSection>

      <FormSection number={2} title="Le trajet" theme={theme}>
        <View style={styles.row}>
          <Field label="Ville de départ" error={shown("departureCity")} style={styles.rowItem}>
            <Input
              placeholder="Ex. Paris"
              value={form.departureCity}
              onChangeText={(v) => update("departureCity", v)}
              maxLength={100}
              error={shown("departureCity")}
            />
          </Field>
          <Field label="Pays" error={shown("departureCountry")} style={styles.rowItem}>
            <Input
              placeholder="Ex. France"
              value={form.departureCountry}
              onChangeText={(v) => update("departureCountry", v)}
              maxLength={100}
              error={shown("departureCountry")}
            />
          </Field>
        </View>
        <View style={styles.row}>
          <Field label="Ville d'arrivée" error={shown("arrivalCity")} style={styles.rowItem}>
            <Input
              placeholder="Ex. Dakar"
              value={form.arrivalCity}
              onChangeText={(v) => update("arrivalCity", v)}
              maxLength={100}
              error={shown("arrivalCity")}
            />
          </Field>
          <Field label="Pays" error={shown("arrivalCountry")} style={styles.rowItem}>
            <Input
              placeholder="Ex. Sénégal"
              value={form.arrivalCountry}
              onChangeText={(v) => update("arrivalCountry", v)}
              maxLength={100}
              error={shown("arrivalCountry")}
            />
          </Field>
        </View>
        <DateField
          label="Date de départ"
          value={form.departureDate}
          onChange={setDepartureDate}
          minimumDate={departureMin}
          error={shown("departureDate")}
          theme={theme}
        />
        <DateField
          label="Date d'arrivée"
          optional
          value={form.arrivalDate}
          onChange={(v) => update("arrivalDate", v)}
          minimumDate={arrivalMin}
          error={shown("arrivalDate")}
          theme={theme}
        />
      </FormSection>

      <FormSection number={3} title="Capacité et prix" theme={theme}>
        <View style={styles.row}>
          <Field label="Kilos disponibles" error={shown("availableKg")} style={styles.rowItem}>
            <Input
              placeholder="Ex. 23"
              keyboardType="decimal-pad"
              value={form.availableKg}
              onChangeText={(v) => update("availableKg", v)}
              maxLength={8}
              error={shown("availableKg")}
            />
          </Field>
          <Field label="Prix au kilo (€)" error={shown("pricePerKg")} style={styles.rowItem}>
            <Input
              placeholder="Ex. 8"
              keyboardType="decimal-pad"
              value={form.pricePerKg}
              onChangeText={(v) => update("pricePerKg", v)}
              maxLength={9}
              error={shown("pricePerKg")}
            />
          </Field>
        </View>
      </FormSection>

      <FormSection
        number={4}
        title="Détails (facultatif)"
        help="Utile aux expéditeurs pour savoir où déposer et récupérer leurs colis."
        theme={theme}
      >
        <Field label="Adresse de dépôt" optional error={shown("pickupAddress")}>
          <Input
            placeholder="Ex. 12 rue Myrha, 75018 Paris"
            value={form.pickupAddress}
            onChangeText={(v) => update("pickupAddress", v)}
            maxLength={300}
            error={shown("pickupAddress")}
          />
        </Field>
        <Field label="Adresse de retrait" optional error={shown("dropoffAddress")}>
          <Input
            placeholder="Ex. Marché Sandaga, Dakar"
            value={form.dropoffAddress}
            onChangeText={(v) => update("dropoffAddress", v)}
            maxLength={300}
            error={shown("dropoffAddress")}
          />
        </Field>
        <Field
          label="Description"
          optional
          error={shown("description")}
          hint={`${form.description.length}/2000 caractères`}
        >
          <Input
            placeholder="Ex. Pas de liquides ni de denrées périssables. Dépôt jusqu'à la veille du départ."
            value={form.description}
            onChangeText={(v) => update("description", v)}
            multiline
            maxLength={2000}
            textAlignVertical="top"
            error={shown("description")}
          />
        </Field>
      </FormSection>

      <FormSection number={5} title="Publication" theme={theme}>
        <CheckOption
          checked={form.isActive}
          onToggle={() => update("isActive", !form.isActive)}
          title="Publier tout de suite"
          help="Décochez pour créer l'annonce sans l'afficher : vous pourrez l'activer plus tard depuis la liste."
          theme={theme}
        />
      </FormSection>

      <PreviewCard title="Son annonce dans la liste GP" theme={theme}>
        <View style={styles.previewRow}>
          <View style={[styles.previewIcon, { backgroundColor: theme.pale }]}>
            <Ionicons name="airplane" size={17} color={theme.main} />
          </View>
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.previewTitle,
                !form.departureCity.trim() && !form.arrivalCity.trim() && styles.previewPlaceholder,
              ]}
              numberOfLines={1}
            >
              {routeFrom} → {routeTo}
            </Text>
            <Text style={styles.previewSub} numberOfLines={1}>
              {(form.departureCountry.trim() || "Pays") + " → " + (form.arrivalCountry.trim() || "Pays")}
            </Text>
          </View>
        </View>
        <View style={styles.previewLine}>
          <Ionicons name="calendar-outline" size={13} color="#64748B" />
          <Text style={styles.previewSub}>
            {parseDate(form.departureDate)
              ? `Départ le ${formatDateFr(form.departureDate, true)}`
              : "Date de départ"}
          </Text>
        </View>
        <View style={styles.previewStats}>
          <View style={[styles.previewChip, { backgroundColor: theme.pale }]}>
            <Text style={[styles.previewChipText, { color: theme.dark }]}>
              {!isNaN(kg) && kg > 0 ? `${formatNumberFr(kg)} kg dispo` : "… kg dispo"}
            </Text>
          </View>
          <View style={[styles.previewChip, { backgroundColor: theme.pale }]}>
            <Text style={[styles.previewChipText, { color: theme.dark }]}>
              {!isNaN(price) && price > 0 ? `${formatNumberFr(price)} €/kg` : "… €/kg"}
            </Text>
          </View>
        </View>
        <View style={styles.previewLine}>
          <Ionicons name="person-outline" size={13} color="#64748B" />
          <Text style={styles.previewSub} numberOfLines={1}>
            {selectedUser?.full_name || "Voyageur"}
          </Text>
        </View>
      </PreviewCard>

      <FormFooter
        apiError={apiError}
        showSummary={attempted && hasErrors(errors)}
        submitting={submitting}
        submitLabel="Publier l'annonce"
        onCancel={onCancel}
        onSubmit={handleSubmit}
        theme={theme}
      />
    </View>
  );
}

/* ──────────────────────────────────────────────
   Styles
   ────────────────────────────────────────────── */

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 18,
  },

  // En-tête
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 6,
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    marginTop: 4,
    fontSize: 13.5,
    lineHeight: 19,
    color: "#64748B",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },

  // Sections numérotées
  section: {
    paddingVertical: 18,
  },
  sectionDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E2E8F0",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 14,
  },
  sectionBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionBadgeText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
    lineHeight: 26,
  },
  sectionHelp: {
    fontSize: 13,
    lineHeight: 18,
    color: "#64748B",
    marginTop: 1,
  },
  sectionBody: {
    gap: 14,
  },

  // Champs
  field: {
    gap: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1E293B",
  },
  labelOptional: {
    fontWeight: "400",
    color: "#94A3B8",
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: "#D7DEE7",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: "#0F172A",
    backgroundColor: "#FFFFFF",
  },
  inputMultiline: {
    minHeight: 112,
    paddingTop: 12,
  },
  inputFocused: {
    borderColor: "#1D6B45",
  },
  inputError: {
    borderColor: "#DC2626",
  },
  fieldError: {
    fontSize: 12.5,
    lineHeight: 17,
    color: "#DC2626",
    fontWeight: "500",
  },
  fieldHint: {
    fontSize: 12,
    color: "#94A3B8",
    textAlign: "right",
  },
  row: {
    flexDirection: "row",
    gap: 10,
  },
  rowItem: {
    flex: 1,
  },

  // Puces
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#D7DEE7",
    backgroundColor: "#FFFFFF",
  },
  chipText: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#334155",
  },
  chipTextActive: {
    color: "#FFFFFF",
  },

  // Case à cocher stylée
  checkOption: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  checkOptionOff: {
    backgroundColor: "#FFFFFF",
    borderColor: "#D7DEE7",
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "#94A3B8",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
    backgroundColor: "#FFFFFF",
  },
  checkTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F172A",
  },
  checkHelp: {
    fontSize: 13,
    lineHeight: 18,
    color: "#475569",
    marginTop: 2,
  },

  // Compte choisi
  userCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D7DEE7",
    backgroundColor: "#FFFFFF",
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 15,
    fontWeight: "800",
  },
  userName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  userSub: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 2,
  },
  changeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  changeBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  choosePlaceholder: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
  },
  choosePlaceholderText: {
    fontSize: 15,
    fontWeight: "700",
  },

  // Modale de choix du compte
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.5)",
    justifyContent: "flex-start",
    paddingTop: 80,
    paddingHorizontal: 18,
  },
  pickerCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
    flex: 1,
    marginRight: 8,
  },
  pickerSearch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#D7DEE7",
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 46,
    marginBottom: 8,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 15,
    color: "#0F172A",
    paddingVertical: 10,
  },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  pickerItemDisabled: {
    opacity: 0.45,
  },
  pickerItemName: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0F172A",
  },
  pickerItemSub: {
    fontSize: 12.5,
    color: "#64748B",
    marginTop: 2,
  },
  pickerEmpty: {
    textAlign: "center",
    color: "#94A3B8",
    paddingVertical: 24,
    fontSize: 14,
  },

  // Date
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dateBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dateBtnText: {
    fontSize: 15,
    color: "#0F172A",
  },
  dateClear: {
    padding: 4,
  },
  dateModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.5)",
    justifyContent: "flex-end",
  },
  dateModalCard: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 28,
  },
  dateModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  dateModalTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  dateModalConfirm: {
    fontSize: 15,
    fontWeight: "800",
  },

  // Aperçu
  preview: {
    marginTop: 4,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  previewLabel: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  previewInner: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#EDF1F5",
  },
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  previewIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  previewTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
  },
  previewPlaceholder: {
    color: "#94A3B8",
  },
  previewSub: {
    fontSize: 13,
    color: "#64748B",
    flexShrink: 1,
  },
  previewLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  previewChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  previewStats: {
    flexDirection: "row",
    gap: 6,
  },
  previewChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  previewChipText: {
    fontSize: 12.5,
    fontWeight: "700",
  },

  // Pied de formulaire
  footer: {
    marginTop: 18,
    gap: 12,
  },
  apiError: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  apiErrorText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: "#B91C1C",
    fontWeight: "500",
  },
  summaryError: {
    fontSize: 13,
    lineHeight: 18,
    color: "#DC2626",
    fontWeight: "500",
  },
  footerButtons: {
    flexDirection: "row",
    gap: 10,
  },
  cancelBtn: {
    minHeight: 52,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#334155",
  },
  submitBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  submitBtnDisabled: {
    opacity: 0.6,
  },
  submitBtnText: {
    fontSize: 15.5,
    fontWeight: "800",
    color: "#FFFFFF",
  },
});
