import { db } from "../db";

/**
 * Compteurs du badge : notifications non lues et commandes reçues en attente (traiteur et GP).
 * Quatre comptages exécutés en parallèle (aucune ligne chargée en mémoire).
 */
export const getUnreadSummary = async (userId: string) => {
  const [unreadNotifCount, pendingOrders, pendingCommandes, pendingGpRequests] = await Promise.all([
    db.notification.count({ where: { user_id: userId, is_read: false } }),
    db.order.count({ where: { status: "pending", traiteur: { user_id: userId } } }),
    db.commandeTraiteur.count({ where: { statut: "en_attente", traiteur: { user_id: userId } } }),
    db.gpRequest.count({ where: { status: "pending", listing: { gp_id: userId } } }),
  ]);

  const pendingReceivedCount = pendingOrders + pendingCommandes + pendingGpRequests;
  return {
    unread_count: Math.max(unreadNotifCount, pendingReceivedCount),
    unread_notifs_only: unreadNotifCount,
    pending_received_count: pendingReceivedCount,
  };
};

export const getUserNotifications = async (userId: string) => {
  const [notifications, summary] = await Promise.all([
    db.notification.findMany({
      where: { user_id: userId },
      orderBy: { created_at: "desc" },
      take: 50,
    }),
    getUnreadSummary(userId),
  ]);
  return { notifications, ...summary };
};

export const markNotificationAsRead = async (
  notificationId: string,
  userId: string,
) => {
  return await db.notification.updateMany({
    where: {
      id: notificationId,
      user_id: userId,
    },
    data: {
      is_read: true,
    },
  });
};

export const markAllNotificationsAsRead = async (userId: string) => {
  return await db.notification.updateMany({
    where: {
      user_id: userId,
      is_read: false,
    },
    data: {
      is_read: true,
    },
  });
};

// Toujours limité aux notifications de l'utilisateur, administrateurs compris :
// "Tout effacer" depuis un compte admin supprimait auparavant les notifications de TOUS les utilisateurs.
export const deleteNotification = async (
  notificationId: string,
  userId: string,
) => {
  return await db.notification.deleteMany({
    where: {
      id: notificationId,
      user_id: userId,
    },
  });
};

export const clearAllNotifications = async (userId: string) => {
  return await db.notification.deleteMany({
    where: {
      user_id: userId,
    },
  });
};

