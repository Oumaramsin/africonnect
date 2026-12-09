import { db } from "../db";

export const updateStateTraiteur = async (id: string, is_active: boolean) => {
  const updated = await db.traiteur.update({
    where: { id: id },
    data: {
      is_active: is_active ? true : false,
    },
  });

  if (updated.user_id) {
    try {
      await db.notification.create({
        data: {
          user_id: updated.user_id,
          type: "statut_partenaire",
          titre: is_active ? "Compte traiteur réactivé" : "Compte traiteur suspendu",
          message: is_active
            ? "Votre compte traiteur a été réactivé avec succès par l'administration."
            : "Votre compte traiteur a été temporairement suspendu par l'administration.",
          data: { traiteur_id: id, is_active },
        },
      });
    } catch (err) {
      console.error("Erreur notification statut traiteur:", err);
    }
  }

  return updated;
};
export const deleteTraiteur = async (id: string) => {
  return await db.$transaction(async (tx) => {
    const traiteur = await tx.traiteur.findUnique({
      where: { id: id },
    });

    if (!traiteur) {
      throw new Error("Traiteur introuvable");
    }

    if (traiteur.user_id) {
      const p = await tx.profile.findUnique({
        where: { id: traiteur.user_id },
      });
      if (p && p.role !== "admin") {
        await tx.profile.update({
          where: { id: traiteur.user_id },
          data: { role: "client" },
        });
      }
    }

    return await tx.traiteur.delete({
      where: { id: id },
    });
  });
};

export const createTraiteurFromUser = async (
  userId: string,
  data: {
    name: string;
    bio: string;
    cuisine_type: string[];
    delivery_zones: string[];
    whatsapp?: string;
    image_url?: string;
    is_active?: boolean;
  },
) => {
  return await db.$transaction(async (tx) => {
    const profile = await tx.profile.findUnique({
      where: { id: userId },
    });

    if (!profile) {
      throw new Error(
        "L'utilisateur spécifié n'existe pas en base de données.",
      );
    }

    const existing = await tx.traiteur.findFirst({
      where: { user_id: userId },
    });

    if (existing) {
      throw new Error("Cet utilisateur possède déjà un profil traiteur.");
    }

    const traiteur = await tx.traiteur.create({
      data: {
        user_id: userId,
        name: data.name,
        bio: data.bio,
        cuisine_type: data.cuisine_type,
        delivery_zones: data.delivery_zones,
        whatsapp: data.whatsapp || null,
        image_url: data.image_url || null,
        is_active: data.is_active !== false,
      },
    });

    if (profile.role !== "admin") {
      await tx.profile.update({
        where: { id: userId },
        data: { role: "traiteur" },
      });
    }

    try {
      await tx.notification.create({
        data: {
          user_id: userId,
          type: "statut_partenaire",
          titre: "Statut Traiteur approuvé !",
          // Atelier créé masqué : il ne reçoit pas de commandes tant qu'un admin ne l'a pas activé
          message: data.is_active !== false
            ? "Félicitations, votre compte a été validé en tant que traiteur partenaire Dabari ! Vous pouvez dès à présent configurer vos menus et recevoir des commandes."
            : "Félicitations, votre compte a été validé en tant que traiteur partenaire Dabari ! Vous pouvez dès à présent configurer vos menus ; votre atelier sera visible dès son activation par l'équipe Dabari.",
          data: { traiteur_id: traiteur.id },
        },
      });
    } catch (err) {
      console.error("Erreur notification traiteur approuvé:", err);
    }

    return traiteur;
  });
};

export const getAdminOverview = async () => {
  const [traiteurs, gpListings, profiles] = await Promise.all([
    db.traiteur.findMany({
      orderBy: { created_at: "desc" },
      include: { profile: true },
    }),
    db.gpListing.findMany({
      orderBy: { created_at: "desc" },
      include: { gp: true },
    }),
    db.profile.findMany({
      orderBy: { full_name: "asc" },
      include: {
        traiteurs: { select: { id: true, name: true, is_active: true } },
        gp_listings: { select: { id: true, is_active: true } },
      },
    }),
  ]);
  return { traiteurs, gpListings, profiles };
};

export const updateStateGp = async (id: string, is_active: boolean) => {
  return await db.gpListing.update({
    where: { id: id },
    data: {
      is_active: is_active,
    },
  });
};

export const setAdmin = async (id: string, makeAdmin?: boolean) => {
  return await db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id } });
    if (!user) {
      throw new Error("Utilisateur introuvable.");
    }

    const shouldBeAdmin =
      makeAdmin !== undefined ? makeAdmin : user.role !== "admin";

    let targetRole = "admin";
    if (!shouldBeAdmin) {
      const hasTraiteur = await tx.traiteur.findFirst({
        where: { user_id: id },
      });
      const hasGp = await tx.gpListing.findFirst({
        where: { gp_id: id },
      });
      targetRole = hasTraiteur ? "traiteur" : hasGp ? "gp" : "client";
    }

    const updatedUser = await tx.user.update({
      where: { id },
      data: { role: targetRole },
    });

    const profile = await tx.profile.findUnique({ where: { id } });
    if (profile) {
      await tx.profile.update({
        where: { id },
        data: { role: targetRole },
      });
    }

    return {
      id: updatedUser.id,
      role: targetRole,
      is_admin: targetRole === "admin",
    };
  });
};

export const deleteGp = async (id: string) => {
  return await db.gpListing.delete({
    where: { id: id },
  });
};

export const createGpFromUser = async (
  userId: string,
  data: {
    departure_city: string;
    departure_country: string;
    arrival_city: string;
    arrival_country: string;
    departure_date: Date | string;
    available_kg: number;
    price_per_kg: number;
    arrival_date?: Date | null;
    pickup_address?: string | null;
    dropoff_address?: string | null;
    description?: string | null;
    is_active?: boolean;
  },
) => {
  return await db.$transaction(async (tx) => {
    const profile = await tx.profile.findUnique({
      where: { id: userId },
    });

    if (!profile) {
      throw new Error("L'utilisateur spécifié n'existe pas.");
    }

    const gpListing = await tx.gpListing.create({
      data: {
        gp_id: userId,
        departure_city: data.departure_city,
        departure_country: data.departure_country,
        arrival_city: data.arrival_city,
        arrival_country: data.arrival_country,
        departure_date: new Date(data.departure_date),
        available_kg: data.available_kg,
        price_per_kg: data.price_per_kg,
        arrival_date: data.arrival_date ?? null,
        // Villes de dépôt et de retrait : celles du trajet, comme pour une annonce publiée par un GP
        pickup_address: data.pickup_address ?? null,
        pickup_city: data.departure_city,
        dropoff_address: data.dropoff_address ?? null,
        dropoff_city: data.arrival_city,
        description: data.description ?? null,
        is_active: data.is_active !== false,
      },
      include: {
        gp: true,
      },
    });

    // Un traiteur qui propose aussi du transport garde son rôle (affichage de son espace traiteur)
    if (profile.role !== "admin" && profile.role !== "traiteur") {
      await tx.profile.update({
        where: { id: userId },
        data: { role: "gp" },
      });
    }

    try {
      await tx.notification.create({
        data: {
          user_id: userId,
          type: "statut_partenaire",
          titre: "Statut GP Transporteur approuvé !",
          message: data.is_active !== false
            ? "Félicitations, votre profil de transporteur GP Dabari a été approuvé ! Votre premier trajet a été publié avec succès."
            : "Félicitations, votre profil de transporteur GP Dabari a été approuvé ! Votre premier trajet a été créé et sera visible dès son activation par l'équipe Dabari.",
          data: { listing_id: gpListing.id },
        },
      });
    } catch (err) {
      console.error("Erreur notification GP approuvé:", err);
    }

    return gpListing;
  });
};
