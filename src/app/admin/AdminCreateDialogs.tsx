"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Banknote,
  Calendar,
  Check,
  ChefHat,
  ImagePlus,
  Loader2,
  MapPin,
  Plane,
  Scale,
  Search,
  ShieldAlert,
  User,
  X,
} from "lucide-react";
import { apiErrorMessage, authFetch, sendErrorMessage } from "@/lib/auth";
import { shrinkImageFile } from "@/lib/imageResize";
import { COMMON_CITIES, GP_DESTINATION_FILTERS } from "@/lib/constants/locations";

/*
 * Fenêtres de création du back-office : nouveau traiteur et nouvelle annonce GP.
 * Formulaire en sections numérotées, champs facultatifs signalés, erreurs sous chaque champ et
 * aperçu en direct de la carte publique. Les règles reprennent celles de l'API
 * (backend/src/controllers/adminController.ts) pour signaler les erreurs avant l'envoi.
 */

export type AdminProfile = {
  id: string;
  full_name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  role: string;
};

type ProfileSummary = { full_name: string; phone: string | null; whatsapp: string | null };

export type CreatedTraiteur = {
  id: string;
  user_id: string;
  name: string;
  bio: string;
  cuisine_type: string[];
  delivery_zones: string[];
  whatsapp: string | null;
  is_active: boolean;
  created_at: string;
  profiles?: ProfileSummary | null;
};

export type CreatedGpListing = {
  id: string;
  gp_id: string;
  departure_city: string;
  departure_country: string;
  arrival_city: string;
  arrival_country: string;
  departure_date: string;
  arrival_date?: string | null;
  pickup_city?: string | null;
  dropoff_city?: string | null;
  available_kg: number;
  price_per_kg: number;
  description: string | null;
  is_active: boolean;
  created_at: string;
  profiles?: ProfileSummary | null;
};

// Valeurs enregistrées (inchangées) et libellés affichés
export const CUISINE_OPTIONS = [
  { value: "senegalais", label: "Sénégalais" },
  { value: "ivoirien", label: "Ivoirien" },
  { value: "camerounais", label: "Camerounais" },
  { value: "congolais", label: "Congolais" },
  { value: "malien", label: "Malien" },
  { value: "guineen", label: "Guinéen" },
  { value: "burkinabe", label: "Burkinabè" },
  { value: "togolais", label: "Togolais" },
  { value: "beninois", label: "Béninois" },
];
const cuisineLabel = (value: string) =>
  CUISINE_OPTIONS.find((c) => c.value === value)?.label ?? value;

export const ZONE_OPTIONS = [
  "Paris",
  "Saint-Denis",
  "Aubervilliers",
  "Montreuil",
  "Créteil",
  "Vitry-sur-Seine",
  "Lyon",
  "Marseille",
  "Bordeaux",
  "Toulouse",
];

const COUNTRY_SUGGESTIONS = GP_DESTINATION_FILTERS.filter((f) => f.value !== "tout").map((f) => f.value);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_SELECTED_BYTES = 20 * 1024 * 1024;

const todayIso = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
};

const parseDecimal = (value: string) => Number.parseFloat(value.replace(",", ".").trim());

const formatFrDate = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
};

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";

/** Adresse e-mail technique créée pour un compte sans e-mail : inutile à afficher. */
const visibleEmail = (email: string | null) =>
  email && !email.endsWith("@dabari.app") ? email : null;

/* ─────────────────────────── Briques communes ─────────────────────────── */

const inputBase =
  "w-full h-12 px-4 rounded-xl border bg-white text-[15px] text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-4";
const inputOk = "border-slate-300 focus:border-[#1D6B45] focus:ring-[#1D6B45]/15";
const inputKo = "border-red-400 focus:border-red-500 focus:ring-red-500/15";
const fieldClass = (error?: string) => `${inputBase} ${error ? inputKo : inputOk}`;

function Field({
  label,
  optional,
  error,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  optional?: boolean;
  error?: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={htmlFor} className="block text-sm font-semibold text-slate-800 mb-2">
        {label}
        {optional && <span className="font-normal text-slate-400"> (facultatif)</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

function Section({
  index,
  title,
  description,
  children,
  last,
}: {
  index: number;
  title: string;
  description?: string;
  children: ReactNode;
  last?: boolean;
}) {
  return (
    <section className={last ? "" : "pb-7 mb-7 border-b border-slate-200"}>
      <div className="flex items-center gap-3 mb-1">
        <span className="w-8 h-8 rounded-full bg-[#1D6B45] text-white text-sm font-bold flex items-center justify-center shrink-0">
          {index}
        </span>
        <h3 className="text-lg font-extrabold text-slate-900">{title}</h3>
      </div>
      {description && <p className="text-sm text-slate-500 ml-11">{description}</p>}
      <div className="mt-5 sm:ml-11 space-y-5">{children}</div>
    </section>
  );
}

function CheckCard({
  checked,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  description: string;
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-2xl border px-4 py-3.5 cursor-pointer transition-colors ${
        checked ? "border-[#1D6B45] bg-[#F0F7F2]" : "border-slate-300 bg-white hover:bg-slate-50"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        aria-hidden
        className={`mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 peer-focus-visible:ring-4 peer-focus-visible:ring-[#1D6B45]/20 ${
          checked ? "bg-[#1D6B45] border-[#1D6B45]" : "border-slate-400 bg-white"
        }`}
      >
        {checked && <Check size={14} strokeWidth={3} className="text-white" />}
      </span>
      <span>
        <span className="block text-sm font-bold text-slate-900">{title}</span>
        <span className="block text-xs text-slate-500 mt-0.5">{description}</span>
      </span>
    </label>
  );
}

function Chips({
  options,
  selected,
  onToggle,
  invalid,
}: {
  options: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string) => void;
  invalid?: boolean;
}) {
  return (
    <div className={`flex flex-wrap gap-2 ${invalid ? "rounded-xl ring-1 ring-red-300 p-2 -m-2" : ""}`}>
      {options.map((option) => {
        const active = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(option.value)}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-sm font-semibold border transition-colors cursor-pointer ${
              active
                ? "bg-[#1D6B45] border-[#1D6B45] text-white"
                : "bg-white border-slate-300 text-slate-700 hover:border-[#1D6B45] hover:text-[#1D6B45]"
            }`}
          >
            {active && <Check size={14} strokeWidth={3} />}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Choix d'un compte : recherche par nom, téléphone ou e-mail, puis carte du compte retenu. */
function ProfilePicker({
  profiles,
  value,
  onChange,
  unavailable,
  unavailableLabel,
  error,
  inputId,
}: {
  profiles: AdminProfile[];
  value: string;
  onChange: (id: string) => void;
  unavailable?: Set<string>;
  unavailableLabel?: string;
  error?: string;
  inputId: string;
}) {
  const [query, setQuery] = useState("");
  const selected = profiles.find((p) => p.id === value) ?? null;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? profiles.filter(
          (p) =>
            p.full_name?.toLowerCase().includes(q) ||
            p.phone?.replace(/\s/g, "").includes(q.replace(/\s/g, "")) ||
            visibleEmail(p.email)?.toLowerCase().includes(q),
        )
      : profiles;
    return list.slice(0, 8);
  }, [profiles, query]);

  if (selected) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-[#1D6B45] bg-[#F0F7F2] px-4 py-3">
        <span className="w-10 h-10 rounded-full bg-[#1D6B45] text-white text-sm font-bold flex items-center justify-center shrink-0">
          {initials(selected.full_name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 truncate">{selected.full_name}</p>
          <p className="text-xs text-slate-600 truncate">
            {[selected.phone, visibleEmail(selected.email)].filter(Boolean).join(" · ") || "Aucun contact renseigné"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onChange("");
            setQuery("");
          }}
          className="text-sm font-semibold text-[#1D6B45] hover:underline cursor-pointer shrink-0"
        >
          Changer
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher par nom, téléphone ou e-mail"
          className={`${fieldClass(error)} pl-11`}
          autoComplete="off"
        />
      </div>
      <ul className="mt-2 max-h-60 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
        {matches.length === 0 ? (
          <li className="px-4 py-3 text-sm text-slate-500">
            Aucun compte trouvé. Créez-le d&apos;abord depuis l&apos;onglet Utilisateurs.
          </li>
        ) : (
          matches.map((p) => {
            const disabled = unavailable?.has(p.id) ?? false;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(p.id)}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">
                    {initials(p.full_name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900 truncate">{p.full_name}</span>
                    <span className="block text-xs text-slate-500 truncate">
                      {[p.phone, visibleEmail(p.email)].filter(Boolean).join(" · ") || "Aucun contact renseigné"}
                    </span>
                  </span>
                  {disabled && unavailableLabel && (
                    <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-full px-2 py-0.5 shrink-0">
                      {unavailableLabel}
                    </span>
                  )}
                </button>
              </li>
            );
          })
        )}
      </ul>
      {error && (
        <p className="mt-1.5 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Cadre commun : fenêtre modale, en-tête, corps défilant (formulaire + aperçu) et pied fixe. */
function DialogShell({
  title,
  subtitle,
  onClose,
  busy,
  preview,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  busy: boolean;
  preview: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();

  // Échap ferme la fenêtre (sauf pendant l'envoi) ; la page derrière ne défile plus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [busy, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white w-full sm:max-w-5xl max-h-[94vh] sm:max-h-[90vh] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        <header className="flex items-start justify-between gap-4 px-5 sm:px-7 pt-6 pb-4 border-b border-slate-200">
          <div>
            <h2 id={titleId} className="text-xl sm:text-2xl font-extrabold text-slate-900">
              {title}
            </h2>
            <p className="text-sm text-slate-500 mt-1">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Fermer"
            className="p-2 -mr-2 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <X size={22} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-8 px-5 sm:px-7 py-6">
            <div className="min-w-0">{children}</div>
            <aside className="lg:sticky lg:top-0 self-start">{preview}</aside>
          </div>
        </div>

        <footer className="border-t border-slate-200 px-5 sm:px-7 py-4 bg-white">{footer}</footer>
      </div>
    </div>
  );
}

function DialogFooter({
  error,
  busy,
  onCancel,
  submitLabel,
  busyLabel,
  formId,
}: {
  error: string | null;
  busy: boolean;
  onCancel: () => void;
  submitLabel: string;
  busyLabel: string;
  formId: string;
}) {
  return (
    <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3">
      <div className="flex-1 min-w-0">
        {error && (
          <p className="flex items-start gap-2 text-sm font-medium text-red-700" role="alert">
            <ShieldAlert size={18} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </p>
        )}
      </div>
      <div className="flex gap-3 sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="flex-1 sm:flex-none h-12 px-6 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          Annuler
        </button>
        <button
          type="submit"
          form={formId}
          disabled={busy}
          className="flex-1 sm:flex-none h-12 px-6 rounded-xl bg-[#1D6B45] text-white text-sm font-bold hover:bg-[#155235] disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
        >
          {busy && <Loader2 size={18} className="animate-spin" />}
          {busy ? busyLabel : submitLabel}
        </button>
      </div>
    </div>
  );
}

function PreviewFrame({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div className="rounded-3xl bg-[#EEF3EF] p-4">
      <p className="text-sm font-bold text-slate-600 mb-3">{title}</p>
      {children}
      <p className="text-xs text-slate-500 mt-3 leading-relaxed">{note}</p>
    </div>
  );
}

/** Fait défiler jusqu'au premier champ en erreur après une tentative d'envoi. */
const focusFirstError = (form: HTMLFormElement | null) => {
  requestAnimationFrame(() => {
    const target = form?.querySelector<HTMLElement>("[data-invalid='true']");
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.focus();
  });
};

/* ─────────────────────────── Nouveau traiteur ─────────────────────────── */

type TraiteurErrors = Partial<Record<"user_id" | "name" | "bio" | "cuisine_type" | "whatsapp" | "photo", string>>;

export function TraiteurCreateDialog({
  profiles,
  unavailableUserIds,
  onClose,
  onCreated,
}: {
  profiles: AdminProfile[];
  unavailableUserIds: Set<string>;
  onClose: () => void;
  onCreated: (traiteur: CreatedTraiteur) => void;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [userId, setUserId] = useState("");
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [zones, setZones] = useState<string[]>([]);
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [whatsapp, setWhatsapp] = useState("");
  const [publishNow, setPublishNow] = useState(true);
  const [photo, setPhoto] = useState<File | null>(null);
  // Aperçu local de la photo choisie, en data URL : rien à libérer, et pas d'URL blob révoquée
  // par le double montage des effets en développement (StrictMode)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  // Photo déjà envoyée : une relance après un échec ne la renvoie pas
  const uploadedPhotoRef = useRef<{ file: File; url: string } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const account = profiles.find((p) => p.id === userId) ?? null;
  const accountPhone = account?.whatsapp || account?.phone || null;
  const useAccountNumber = Boolean(accountPhone) && sameWhatsapp;

  const errors: TraiteurErrors = {};
  if (!userId) errors.user_id = "Choisissez le compte qui gérera l'atelier.";
  if (!name.trim()) errors.name = "Indiquez le nom de l'atelier.";
  else if (name.trim().length > 100) errors.name = "100 caractères maximum.";
  if (!bio.trim()) errors.bio = "Présentez l'atelier en quelques lignes.";
  else if (bio.trim().length > 2000) errors.bio = "2 000 caractères maximum.";
  if (cuisines.length === 0) errors.cuisine_type = "Sélectionnez au moins une cuisine.";
  if (!useAccountNumber && whatsapp.trim().length > 30) errors.whatsapp = "30 caractères maximum.";
  const shown = submitted ? errors : {};

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setApiError("Choisissez une image (JPEG, PNG ou WebP).");
      return;
    }
    if (file.size > MAX_SELECTED_BYTES) {
      setApiError("Photo trop lourde : 20 Mo maximum.");
      return;
    }
    setApiError(null);
    setPhoto(file);
    setPhotoPreview(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const uploadPhoto = async (): Promise<string | null | undefined> => {
    if (!photo) return undefined;
    if (uploadedPhotoRef.current?.file === photo) return uploadedPhotoRef.current.url;
    const shrunk = await shrinkImageFile(photo);
    if (shrunk.size > MAX_UPLOAD_BYTES) {
      setApiError("Photo trop lourde même après réduction : choisissez une image plus légère.");
      return null;
    }
    const formData = new FormData();
    formData.append("file", shrunk);
    formData.append("folder", "profiles");
    const res = await authFetch(`${process.env.NEXT_PUBLIC_API_URL}/upload/single`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || typeof data?.url !== "string") {
      setApiError(apiErrorMessage(data, "L'envoi de la photo a échoué."));
      return null;
    }
    uploadedPhotoRef.current = { file: photo, url: data.url };
    return data.url;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setApiError(null);
    if (Object.keys(errors).length > 0) {
      focusFirstError(formRef.current);
      return;
    }
    setBusy(true);
    try {
      const imageUrl = await uploadPhoto();
      if (imageUrl === null) return;
      const res = await authFetch(`${process.env.NEXT_PUBLIC_API_URL}/admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          name: name.trim(),
          bio: bio.trim(),
          cuisine_type: cuisines,
          delivery_zones: zones,
          whatsapp: (useAccountNumber ? accountPhone : whatsapp.trim()) || null,
          image_url: imageUrl,
          is_active: publishNow,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.data?.traiteur) {
        setApiError(apiErrorMessage(data, "La création du traiteur a échoué."));
        return;
      }
      onCreated({
        ...data.data.traiteur,
        profiles: account
          ? { full_name: account.full_name, phone: account.phone, whatsapp: account.whatsapp }
          : null,
      });
    } catch (err) {
      setApiError(sendErrorMessage(err, "Une erreur est survenue. Réessayez."));
    } finally {
      setBusy(false);
    }
  };

  const preview = (
    <PreviewFrame
      title="Sa carte dans la liste des traiteurs"
      note="L'atelier apparaît dans la liste publique dès que son premier plat disponible est ajouté, depuis son espace traiteur."
    >
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="relative h-40 bg-gradient-to-br from-[#1D6B45] to-[#0B3B24] flex items-center justify-center">
          {photoPreview ? (
            // eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:), non optimisable
            <img src={photoPreview} alt="" className="absolute inset-0 w-full h-full object-cover" />
          ) : (
            <ChefHat size={44} className="text-white/40" />
          )}
          {zones[0] && (
            <span className="absolute top-3 left-3 inline-flex items-center gap-1 bg-white text-slate-900 text-xs font-bold rounded-full px-2.5 py-1 shadow-sm">
              <MapPin size={13} /> {zones[0]}
              {zones.length > 1 && ` +${zones.length - 1}`}
            </span>
          )}
          {!publishNow && (
            <span className="absolute top-3 right-3 bg-slate-900/70 text-white text-[11px] font-bold rounded-full px-2.5 py-1">
              Masqué
            </span>
          )}
        </div>
        <div className="p-4">
          <p className={`text-lg font-extrabold truncate ${name.trim() ? "text-slate-900" : "text-slate-300"}`}>
            {name.trim() || "Nom de l'atelier"}
          </p>
          <p className="text-xs text-slate-500 line-clamp-2 mt-1 min-h-[2rem]">
            {bio.trim() || "Sa présentation s'affichera ici."}
          </p>
          <div className="flex flex-wrap gap-1.5 mt-3 min-h-[1.5rem]">
            {cuisines.map((c) => (
              <span key={c} className="text-[11px] font-semibold bg-[#E8F5E9] text-[#1D6B45] rounded-full px-2.5 py-0.5">
                {cuisineLabel(c)}
              </span>
            ))}
          </div>
          <div className="border-t border-slate-100 mt-3 pt-3 text-sm font-semibold text-slate-500">
            Aucun plat pour l&apos;instant
          </div>
        </div>
      </div>
    </PreviewFrame>
  );

  return (
    <DialogShell
      title="Nouveau traiteur"
      subtitle="Quelques informations, et l'atelier est créé. Ses plats s'ajoutent ensuite depuis son espace."
      onClose={onClose}
      busy={busy}
      preview={preview}
      footer={
        <DialogFooter
          error={apiError}
          busy={busy}
          onCancel={onClose}
          submitLabel="Créer le traiteur"
          busyLabel="Création…"
          formId={formId}
        />
      }
    >
      <form id={formId} ref={formRef} onSubmit={submit} noValidate>
        <Section index={1} title="Le compte" description="La personne qui gérera l'atelier et recevra les commandes.">
          <div data-invalid={Boolean(shown.user_id)}>
            <Field label="Compte du gérant" error={undefined} htmlFor={`${formId}-user`}>
              <ProfilePicker
                inputId={`${formId}-user`}
                profiles={profiles}
                value={userId}
                onChange={setUserId}
                unavailable={unavailableUserIds}
                unavailableLabel="A déjà un atelier"
                error={shown.user_id}
              />
            </Field>
          </div>
        </Section>

        <Section index={2} title="L'atelier">
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-5 items-start">
            <Field label="Nom de l'atelier" error={shown.name} htmlFor={`${formId}-name`}>
              <input
                id={`${formId}-name`}
                data-invalid={Boolean(shown.name)}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. : Saveurs de Dakar"
                maxLength={100}
                className={fieldClass(shown.name)}
              />
            </Field>
            <Field label="Photo" optional>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-12 px-4 rounded-xl border border-dashed border-slate-400 text-sm font-semibold text-slate-700 hover:border-[#1D6B45] hover:text-[#1D6B45] inline-flex items-center gap-2 cursor-pointer"
                >
                  <ImagePlus size={18} />
                  {photo ? "Changer" : "Ajouter"}
                </button>
                {photo && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoto(null);
                      setPhotoPreview(null);
                    }}
                    className="h-12 px-3 rounded-xl text-sm font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    Retirer
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  pickPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </Field>
          </div>
          <Field
            label="Présentation"
            error={shown.bio}
            hint={`${bio.trim().length} / 2 000 caractères`}
            htmlFor={`${formId}-bio`}
          >
            <textarea
              id={`${formId}-bio`}
              data-invalid={Boolean(shown.bio)}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={4}
              maxLength={2000}
              placeholder="Spécialités, savoir-faire, prestations pour événements…"
              className={`${fieldClass(shown.bio)} h-auto py-3 resize-none`}
            />
          </Field>
        </Section>

        <Section index={3} title="Cuisines et livraison">
          <div data-invalid={Boolean(shown.cuisine_type)}>
            <Field label="Cuisines proposées" error={shown.cuisine_type} hint="Au moins une.">
              <Chips
                options={CUISINE_OPTIONS}
                selected={cuisines}
                onToggle={(v) => setCuisines((prev) => toggle(prev, v))}
                invalid={Boolean(shown.cuisine_type)}
              />
            </Field>
          </div>
          <Field label="Zones de livraison" optional>
            <Chips
              options={ZONE_OPTIONS.map((z) => ({ value: z, label: z }))}
              selected={zones}
              onToggle={(v) => setZones((prev) => toggle(prev, v))}
            />
          </Field>
        </Section>

        <Section
          index={4}
          title="Contact et publication"
          description="Les clients joignent le traiteur sur WhatsApp depuis sa fiche."
          last
        >
          {accountPhone ? (
            <CheckCard
              checked={sameWhatsapp}
              onChange={setSameWhatsapp}
              title={`Le même numéro pour WhatsApp (${accountPhone})`}
              description="Décochez si les clients doivent écrire à un autre numéro."
            />
          ) : null}
          {!useAccountNumber && (
            <Field label="Numéro WhatsApp" optional error={shown.whatsapp} htmlFor={`${formId}-wa`}>
              <input
                id={`${formId}-wa`}
                data-invalid={Boolean(shown.whatsapp)}
                type="tel"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="Ex. : +33 6 12 34 56 78"
                maxLength={30}
                className={fieldClass(shown.whatsapp)}
              />
            </Field>
          )}
          <CheckCard
            checked={publishNow}
            onChange={setPublishNow}
            title="Activer l'atelier tout de suite"
            description="Décochez pour le créer masqué : vous l'activerez plus tard depuis la liste."
          />
        </Section>
      </form>
    </DialogShell>
  );
}

/* ─────────────────────────── Nouvelle annonce GP ─────────────────────────── */

type GpErrors = Partial<
  Record<
    | "user_id"
    | "departure_city"
    | "departure_country"
    | "arrival_city"
    | "arrival_country"
    | "departure_date"
    | "arrival_date"
    | "available_kg"
    | "price_per_kg",
    string
  >
>;

export function GpCreateDialog({
  profiles,
  onClose,
  onCreated,
}: {
  profiles: AdminProfile[];
  onClose: () => void;
  onCreated: (listing: CreatedGpListing) => void;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [userId, setUserId] = useState("");
  const [departureCity, setDepartureCity] = useState("");
  const [departureCountry, setDepartureCountry] = useState("");
  const [arrivalCity, setArrivalCity] = useState("");
  const [arrivalCountry, setArrivalCountry] = useState("");
  const [departureDate, setDepartureDate] = useState("");
  const [arrivalDate, setArrivalDate] = useState("");
  const [kg, setKg] = useState("");
  const [price, setPrice] = useState("");
  const [pickupAddress, setPickupAddress] = useState("");
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [description, setDescription] = useState("");
  const [publishNow, setPublishNow] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const traveler = profiles.find((p) => p.id === userId) ?? null;
  const today = todayIso();
  const kgValue = parseDecimal(kg);
  const priceValue = parseDecimal(price);

  const errors: GpErrors = {};
  if (!userId) errors.user_id = "Choisissez le compte du voyageur.";
  if (!departureCity.trim()) errors.departure_city = "Ville de départ requise.";
  if (!departureCountry.trim()) errors.departure_country = "Pays de départ requis.";
  if (!arrivalCity.trim()) errors.arrival_city = "Ville d'arrivée requise.";
  if (!arrivalCountry.trim()) errors.arrival_country = "Pays d'arrivée requis.";
  else if (
    departureCountry.trim() &&
    departureCountry.trim().toLowerCase() === arrivalCountry.trim().toLowerCase()
  )
    errors.arrival_country = "Le pays d'arrivée doit être différent du pays de départ.";
  if (!departureDate) errors.departure_date = "Date de départ requise.";
  else if (departureDate < today) errors.departure_date = "La date de départ est passée.";
  if (arrivalDate && departureDate && arrivalDate < departureDate)
    errors.arrival_date = "L'arrivée ne peut pas précéder le départ.";
  if (!kg.trim()) errors.available_kg = "Indiquez les kilos disponibles.";
  else if (!(kgValue > 0) || kgValue > 1000) errors.available_kg = "Plus de 0 kg, 1 000 kg maximum.";
  if (!price.trim()) errors.price_per_kg = "Indiquez le prix au kilo.";
  else if (!(priceValue > 0) || priceValue > 10000) errors.price_per_kg = "Plus de 0 €, 10 000 € maximum.";
  const shown = submitted ? errors : {};

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setApiError(null);
    if (Object.keys(errors).length > 0) {
      focusFirstError(formRef.current);
      return;
    }
    setBusy(true);
    try {
      const res = await authFetch(`${process.env.NEXT_PUBLIC_API_URL}/admin/gp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          departure_city: departureCity.trim(),
          departure_country: departureCountry.trim(),
          arrival_city: arrivalCity.trim(),
          arrival_country: arrivalCountry.trim(),
          departure_date: departureDate,
          arrival_date: arrivalDate || null,
          available_kg: kgValue,
          price_per_kg: priceValue,
          pickup_address: pickupAddress.trim() || null,
          dropoff_address: dropoffAddress.trim() || null,
          description: description.trim() || null,
          is_active: publishNow,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.data?.gp) {
        setApiError(apiErrorMessage(data, "La publication de l'annonce a échoué."));
        return;
      }
      onCreated({
        ...data.data.gp,
        profiles: traveler
          ? { full_name: traveler.full_name, phone: traveler.phone, whatsapp: traveler.whatsapp }
          : null,
      });
    } catch (err) {
      setApiError(sendErrorMessage(err, "Une erreur est survenue. Réessayez."));
    } finally {
      setBusy(false);
    }
  };

  const departureLabel = formatFrDate(departureDate);
  const preview = (
    <PreviewFrame
      title="Son annonce dans la liste GP"
      note="Les clients réservent des kilos sur l'annonce ; le voyageur gère ensuite les demandes depuis son espace."
    >
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-br from-[#D4870A] to-[#A8650A] px-4 py-5 text-white">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-lg font-extrabold truncate">{departureCity.trim() || "Départ"}</p>
              <p className="text-xs text-white/80 truncate">{departureCountry.trim() || "Pays"}</p>
            </div>
            <Plane size={22} className="shrink-0 rotate-45 text-white/90" />
            <div className="min-w-0 text-right">
              <p className="text-lg font-extrabold truncate">{arrivalCity.trim() || "Arrivée"}</p>
              <p className="text-xs text-white/80 truncate">{arrivalCountry.trim() || "Pays"}</p>
            </div>
          </div>
        </div>
        <div className="p-4 space-y-2.5 text-sm">
          <p className="flex items-center gap-2 text-slate-700">
            <Calendar size={16} className="text-[#1D6B45] shrink-0" />
            {departureLabel ?? <span className="text-slate-400">Date de départ</span>}
          </p>
          <p className="flex items-center gap-2 text-slate-700">
            <Scale size={16} className="text-[#1D6B45] shrink-0" />
            {kgValue > 0 ? `${kgValue.toLocaleString("fr-FR")} kg disponibles` : <span className="text-slate-400">Kilos disponibles</span>}
          </p>
          <p className="flex items-center gap-2 font-bold text-[#1D6B45]">
            <Banknote size={16} className="shrink-0" />
            {priceValue > 0 ? `${priceValue.toLocaleString("fr-FR")} € / kg` : <span className="font-normal text-slate-400">Prix au kilo</span>}
          </p>
          <div className="border-t border-slate-100 pt-2.5 flex items-center gap-2 text-slate-600">
            <User size={16} className="shrink-0" />
            <span className="truncate">{traveler?.full_name ?? "Voyageur"}</span>
            {!publishNow && (
              <span className="ml-auto text-[11px] font-bold bg-slate-100 text-slate-600 rounded-full px-2 py-0.5">Masquée</span>
            )}
          </div>
        </div>
      </div>
    </PreviewFrame>
  );

  const cityListId = `${formId}-cities`;
  const countryListId = `${formId}-countries`;

  return (
    <DialogShell
      title="Nouvelle annonce GP"
      subtitle="Le trajet, les kilos et le prix : l'annonce est publiée au nom du voyageur."
      onClose={onClose}
      busy={busy}
      preview={preview}
      footer={
        <DialogFooter
          error={apiError}
          busy={busy}
          onCancel={onClose}
          submitLabel="Publier l'annonce"
          busyLabel="Publication…"
          formId={formId}
        />
      }
    >
      <form id={formId} ref={formRef} onSubmit={submit} noValidate>
        <datalist id={cityListId}>
          {COMMON_CITIES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <datalist id={countryListId}>
          {COUNTRY_SUGGESTIONS.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>

        <Section index={1} title="Le voyageur" description="Le compte qui transporte les colis et reçoit les réservations.">
          <div data-invalid={Boolean(shown.user_id)}>
            <Field label="Compte du voyageur" htmlFor={`${formId}-user`}>
              <ProfilePicker
                inputId={`${formId}-user`}
                profiles={profiles}
                value={userId}
                onChange={setUserId}
                error={shown.user_id}
              />
            </Field>
          </div>
        </Section>

        <Section index={2} title="Le trajet">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Field label="Ville de départ" error={shown.departure_city} htmlFor={`${formId}-dc`}>
              <input
                id={`${formId}-dc`}
                data-invalid={Boolean(shown.departure_city)}
                list={cityListId}
                value={departureCity}
                onChange={(e) => setDepartureCity(e.target.value)}
                placeholder="Ex. : Paris"
                maxLength={100}
                className={fieldClass(shown.departure_city)}
              />
            </Field>
            <Field label="Pays de départ" error={shown.departure_country} htmlFor={`${formId}-dco`}>
              <input
                id={`${formId}-dco`}
                data-invalid={Boolean(shown.departure_country)}
                list={countryListId}
                value={departureCountry}
                onChange={(e) => setDepartureCountry(e.target.value)}
                placeholder="Ex. : France"
                maxLength={100}
                className={fieldClass(shown.departure_country)}
              />
            </Field>
            <Field label="Ville d'arrivée" error={shown.arrival_city} htmlFor={`${formId}-ac`}>
              <input
                id={`${formId}-ac`}
                data-invalid={Boolean(shown.arrival_city)}
                list={cityListId}
                value={arrivalCity}
                onChange={(e) => setArrivalCity(e.target.value)}
                placeholder="Ex. : Dakar"
                maxLength={100}
                className={fieldClass(shown.arrival_city)}
              />
            </Field>
            <Field label="Pays d'arrivée" error={shown.arrival_country} htmlFor={`${formId}-aco`}>
              <input
                id={`${formId}-aco`}
                data-invalid={Boolean(shown.arrival_country)}
                list={countryListId}
                value={arrivalCountry}
                onChange={(e) => setArrivalCountry(e.target.value)}
                placeholder="Ex. : Sénégal"
                maxLength={100}
                className={fieldClass(shown.arrival_country)}
              />
            </Field>
            <Field label="Date de départ" error={shown.departure_date} htmlFor={`${formId}-dd`}>
              <input
                id={`${formId}-dd`}
                data-invalid={Boolean(shown.departure_date)}
                type="date"
                min={today}
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
                className={fieldClass(shown.departure_date)}
              />
            </Field>
            <Field label="Date d'arrivée" optional error={shown.arrival_date} htmlFor={`${formId}-ad`}>
              <input
                id={`${formId}-ad`}
                data-invalid={Boolean(shown.arrival_date)}
                type="date"
                min={departureDate || today}
                value={arrivalDate}
                onChange={(e) => setArrivalDate(e.target.value)}
                className={fieldClass(shown.arrival_date)}
              />
            </Field>
          </div>
        </Section>

        <Section index={3} title="Capacité et prix">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Field label="Kilos disponibles" error={shown.available_kg} htmlFor={`${formId}-kg`}>
              <div className="relative">
                <input
                  id={`${formId}-kg`}
                  data-invalid={Boolean(shown.available_kg)}
                  inputMode="decimal"
                  value={kg}
                  onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ""))}
                  placeholder="Ex. : 20"
                  className={`${fieldClass(shown.available_kg)} pr-12`}
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">kg</span>
              </div>
            </Field>
            <Field label="Prix au kilo" error={shown.price_per_kg} htmlFor={`${formId}-price`}>
              <div className="relative">
                <input
                  id={`${formId}-price`}
                  data-invalid={Boolean(shown.price_per_kg)}
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ""))}
                  placeholder="Ex. : 8"
                  className={`${fieldClass(shown.price_per_kg)} pr-14`}
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">€/kg</span>
              </div>
            </Field>
          </div>
        </Section>

        <Section
          index={4}
          title="Remise des colis et publication"
          description="Où déposer et récupérer les colis. Tout est facultatif et modifiable ensuite."
          last
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Field label="Adresse de dépôt" optional htmlFor={`${formId}-pick`}>
              <input
                id={`${formId}-pick`}
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                placeholder="Ex. : Gare du Nord, Paris"
                maxLength={300}
                className={fieldClass()}
              />
            </Field>
            <Field label="Adresse de retrait" optional htmlFor={`${formId}-drop`}>
              <input
                id={`${formId}-drop`}
                value={dropoffAddress}
                onChange={(e) => setDropoffAddress(e.target.value)}
                placeholder="Ex. : Plateau, Dakar"
                maxLength={300}
                className={fieldClass()}
              />
            </Field>
          </div>
          <Field label="Informations pour les clients" optional htmlFor={`${formId}-desc`}>
            <textarea
              id={`${formId}-desc`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Objets refusés, horaires de dépôt, conditions…"
              className={`${fieldClass()} h-auto py-3 resize-none`}
            />
          </Field>
          <CheckCard
            checked={publishNow}
            onChange={setPublishNow}
            title="Publier l'annonce tout de suite"
            description="Décochez pour la créer masquée : vous l'activerez plus tard depuis la liste."
          />
        </Section>
      </form>
    </DialogShell>
  );
}
