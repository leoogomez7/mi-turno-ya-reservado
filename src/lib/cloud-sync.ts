import type { Booking } from "@/lib/booking-store";
import type { Professional } from "@/lib/professional-store";
import type { AccountRole } from "@/lib/auth";

type CloudSnapshot = { bookings: Booking[]; professionals: Professional[] };
type ReservationStoreResult = { data: CloudSnapshot; stores: Store[] };
export type BookingSlotHold = {
  holdId: string;
  barberId: string;
  date: string;
  time: string;
  duration: number;
  expiresAt: number;
};
export const MAX_BOOKING_RECEIPT_SIZE = 3 * 1024 * 1024;
export type StoreDiscountCoupon = {
  code: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  active: boolean;
};
export type PaymentPriceAdjustment = {
  mode: "none" | "discount" | "surcharge";
  percent: number;
};
export type PaymentPriceAdjustments = Record<
  "efectivo" | "transferencia" | "tarjeta o mercado pago",
  PaymentPriceAdjustment
>;
export type StoreSettings = {
  address: string;
  street: string;
  height: string;
  city: string;
  province: string;
  postalCode: string;
  description: string;
  googleMapsUrl: string;
  googleReviewUrl: string;
  googleRating: number | null;
  googleReviewCount: number;
  coverImage: string;
  whatsapp: string;
  instagram: string;
  transferHolder: string;
  transferBank: string;
  transferCbu: string;
  transferAlias: string;
  noRefunds: boolean;
  allowRefunds: boolean;
  acceptsReceipts: boolean;
  refundPercent: number;
  cancellationWindowMinutes: number;
  discountCoupons: StoreDiscountCoupon[];
  paymentPriceAdjustments: PaymentPriceAdjustments;
};
export type StoreContactSettings = Pick<
  StoreSettings,
  "street" | "height" | "city" | "province" | "postalCode" | "whatsapp" | "instagram"
>;
export type StoreCancellationPolicy = Pick<
  StoreSettings,
  "noRefunds" | "allowRefunds" | "refundPercent" | "cancellationWindowMinutes"
>;
export type StoreMercadoPagoCredentials = {
  publicKeyConfigured: boolean;
  accessTokenConfigured: boolean;
};
export type ClientProfile = { phone: string };
export type BookingNotification = {
  id: string;
  bookingId: string;
  type: string;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  bookingExists?: boolean;
};
export const BOOKING_HIGHLIGHT_KEY = "mi-turno-ya:highlight-booking";
export const RESERVATION_SLOT_HOLD_SESSION_KEY = "mi-turno-ya:reservation-slot-hold";
export type ClientBookings = {
  bookings: Booking[];
  professionals: Professional[];
  occupiedSlots: Pick<
    Booking,
    "id" | "storeCode" | "barberId" | "date" | "time" | "duration" | "status"
  >[];
  stores: Pick<Store, "code" | "name" | "settings">[];
};
export type Store = {
  code: string;
  name: string;
  settings: StoreSettings;
  logo?: string;
  mercadoPagoConfigured?: boolean;
  subscriptionExpiresAt?: string | null;
  subscriptionActive?: boolean;
  subscriptionPlanType?: "trial" | "paid" | "promo" | string;
};
let tokenGetter: (() => Promise<string | undefined>) | undefined;
let activeAccount: string | undefined;
let activeRole: "admin" | "client" | "guest" | "unassigned" = "guest";
let snapshot: CloudSnapshot = { bookings: [], professionals: [] };
let initialized = false;
let storeCode = "";
let availableStores: Store[] = [];
let snapshotRevision = 0;
let cloudSessionRevision = 0;
let activeCloudWrites = 0;
let cloudMutationRevision = 0;
let cloudRefreshInFlight: Promise<void> | null = null;
const reservationStoreCache = new Map<
  string,
  {
    promise: Promise<ReservationStoreResult>;
    result: ReservationStoreResult | null;
    loadedAt: number;
  }
>();

function dispatchCloudReady() {
  window.dispatchEvent(new Event("bookings:changed"));
  window.dispatchEvent(new Event("professionals:changed"));
  window.dispatchEvent(new Event("mi-turno-ya:cloud-ready"));
}

function setSnapshot(next: CloudSnapshot) {
  if (!next || !Array.isArray(next.bookings) || !Array.isArray(next.professionals)) {
    throw new Error("Se devolvió una respuesta incompleta. No se cargaron datos locales.");
  }
  snapshotRevision += 1;
  snapshot = next;
  initialized = true;
  dispatchCloudReady();
}

async function request<T>(
  method: "GET" | "PUT" | "POST",
  body?: unknown,
  requestedStoreCode?: string,
  requestTokenGetter: (() => Promise<string | undefined>) | undefined = tokenGetter,
  isWrite = method !== "GET",
): Promise<T> {
  const requestStoreCode =
    requestedStoreCode === undefined ? storeCode : requestedStoreCode.trim().toUpperCase();
  if (isWrite) {
    activeCloudWrites += 1;
    cloudMutationRevision += 1;
  }
  try {
    const token = await requestTokenGetter?.();
    if (!token && method === "PUT") throw new Error("No se obtuvo una sesión válida de Kinde.");
    const response = await fetch("/api/data", {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(requestStoreCode ? { "X-Store-Code": requestStoreCode } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const result = (await response.json()) as T & {
      error?: string;
      booking?: Booking;
      bookings?: Booking[];
    };
    if (!response.ok)
      throw new Error(result.error || "No se pudo sincronizar con la base de datos.");
    const action =
      body && typeof body === "object" && "action" in body && typeof body.action === "string"
        ? body.action
        : "";
    if (isWrite && action && !action.startsWith("get-")) {
      const updatedAt = new Date().toISOString();
      if (result.booking) result.booking = { ...result.booking, updatedAt };
      if (result.bookings)
        result.bookings = result.bookings.map((booking) => ({ ...booking, updatedAt }));
    }
    return result;
  } finally {
    if (isWrite) activeCloudWrites -= 1;
  }
}

async function writeRecords(
  collection: "bookings" | "professionals",
  records: Array<Booking | Professional>,
  deleteIds: string[] = [],
  requestedStoreCode?: string,
): Promise<Booking[]> {
  if (records.length === 0 && deleteIds.length === 0) return [];
  const targetStoreCode = requestedStoreCode?.trim().toUpperCase() || undefined;
  const result = await request<{ bookings?: Booking[] }>(
    "PUT",
    { collection, records, ...(deleteIds.length ? { deleteIds } : {}) },
    targetStoreCode,
  );
  return collection === "bookings" && Array.isArray(result.bookings) ? result.bookings : [];
}

export async function bootstrapCloudData(
  account: string,
  getToken: () => Promise<string | undefined>,
  requestedStore?: string,
) {
  const accountKey = account.trim().toLowerCase();
  const sessionRevision = ++cloudSessionRevision;
  activeAccount = accountKey;
  tokenGetter = activeAccount === "guest" ? undefined : getToken;
  storeCode = requestedStore?.trim().toUpperCase() || "";
  activeRole = "guest";
  snapshot = { bookings: [], professionals: [] };
  availableStores = [];
  initialized = false;
  snapshotRevision += 1;
  cloudRefreshInFlight = null;

  const result = await request<{
    data: CloudSnapshot;
    role: "admin" | "client" | "guest" | "unassigned";
    storeCode: string | null;
    stores: Store[];
  }>("GET", undefined, "", tokenGetter);
  if (sessionRevision !== cloudSessionRevision || activeAccount !== accountKey) return result.role;
  if (!result.data || !Array.isArray(result.stores))
    throw new Error("Se devolvió una respuesta incompleta.");
  const loadedStoreCode = storeCode || result.storeCode || "";
  storeCode = loadedStoreCode;
  availableStores = result.stores;
  setSnapshot(result.data);
  activeRole = result.role;
  return result.role;
}

export async function refreshCloudData() {
  if (!activeAccount || !initialized || activeCloudWrites > 0) return;
  if (cloudRefreshInFlight) return cloudRefreshInFlight;
  const revisionAtRequest = snapshotRevision;
  const mutationRevisionAtRequest = cloudMutationRevision;
  const sessionAtRequest = cloudSessionRevision;
  const accountAtRequest = activeAccount;
  const refreshPromise = (async () => {
    const result = await request<{ data: CloudSnapshot; stores: Store[] }>("GET");
    if (!result.data || !Array.isArray(result.stores))
      throw new Error("Se devolvió una respuesta incompleta.");
    if (
      sessionAtRequest !== cloudSessionRevision ||
      accountAtRequest !== activeAccount ||
      revisionAtRequest !== snapshotRevision ||
      mutationRevisionAtRequest !== cloudMutationRevision ||
      activeCloudWrites > 0
    )
      return;
    if (
      JSON.stringify(snapshot) === JSON.stringify(result.data) &&
      JSON.stringify(availableStores) === JSON.stringify(result.stores)
    )
      return;
    availableStores = result.stores;
    setSnapshot(result.data);
  })();
  cloudRefreshInFlight = refreshPromise;
  try {
    await refreshPromise;
  } finally {
    if (cloudRefreshInFlight === refreshPromise) cloudRefreshInFlight = null;
  }
}

export async function refreshAdminBookings() {
  if (!activeAccount || !initialized || activeRole !== "admin") return;
  const accountAtRequest = activeAccount;
  const sessionRevisionAtRequest = cloudSessionRevision;
  const snapshotRevisionAtRequest = snapshotRevision;
  const mutationRevisionAtRequest = cloudMutationRevision;
  const result = await request<{ bookings: Booking[] }>(
    "POST",
    { action: "get-admin-bookings" },
    undefined,
    undefined,
    false,
  );
  if (!Array.isArray(result.bookings))
    throw new Error("Se devolvió una respuesta incompleta. No se actualizaron los turnos.");
  if (
    accountAtRequest !== activeAccount ||
    sessionRevisionAtRequest !== cloudSessionRevision ||
    snapshotRevisionAtRequest !== snapshotRevision ||
    mutationRevisionAtRequest !== cloudMutationRevision ||
    activeCloudWrites > 0
  )
    return;
  if (JSON.stringify(snapshot.bookings) === JSON.stringify(result.bookings)) return;
  setSnapshot({ ...snapshot, bookings: result.bookings });
}

export function clearCloudSession() {
  cloudSessionRevision += 1;
  snapshotRevision += 1;
  cloudRefreshInFlight = null;
  activeAccount = undefined;
  activeRole = "guest";
  tokenGetter = undefined;
  snapshot = { bookings: [], professionals: [] };
  initialized = false;
  storeCode = "";
  availableStores = [];
  dispatchCloudReady();
}

export function getCloudRecords(collection: "bookings"): Booking[];
export function getCloudRecords(collection: "professionals"): Professional[];
export function getCloudRecords(collection: "bookings" | "professionals") {
  return snapshot[collection];
}

export function isCloudReady() {
  return initialized && activeAccount !== "guest" && Boolean(tokenGetter);
}

export function isCloudInitialized() {
  return initialized;
}

export async function persistCloudCollection(
  collection: "bookings" | "professionals",
  records: Array<Booking | Professional>,
  requestedStoreCode?: string,
) {
  if (!activeAccount || !initialized)
    throw new Error("La base todavía no está cargada. Reintentá en unos segundos.");
  const writeRevision = ++snapshotRevision;
  activeCloudWrites += 1;
  try {
    const targetStoreCode = requestedStoreCode?.trim().toUpperCase() || storeCode;
    if (!tokenGetter) {
      if (activeAccount === "guest" && collection === "bookings") {
        const booking = records[records.length - 1] as Booking | undefined;
        if (!booking) return;
        const result = await request<{ booking: Booking }>(
          "POST",
          { action: "guest-booking", booking: { ...booking, storeCode: targetStoreCode } },
          targetStoreCode,
        );
        if (!result.booking) throw new Error("No se recibió la reserva confirmada.");
        if (
          writeRevision !== snapshotRevision ||
          activeAccount !== "guest" ||
          storeCode !== targetStoreCode
        )
          return;
        setSnapshot({
          ...snapshot,
          bookings: [
            ...snapshot.bookings.filter((booking) => booking.id !== result.booking.id),
            result.booking,
          ],
        });
        return;
      }
      throw new Error("Iniciá sesión para guardar cambios.");
    }
    const oldIds = new Set(snapshot[collection].map((record) => record.id));
    const nextIds = new Set(records.map((record) => record.id));
    const deleteIds = [...oldIds].filter((id) => !nextIds.has(id));
    const recordsCopy = records
      .filter(
        (record) =>
          collection !== "bookings" ||
          activeRole === "admin" ||
          (record as Booking).customer?.email?.trim().toLowerCase() === activeAccount,
      )
      .map((record) => ({
        ...record,
        storeCode: targetStoreCode,
        ...(collection === "bookings" && activeRole === "client"
          ? {
              appointmentConfirmation: ["confirmed", "pending"].includes(
                (record as Booking).appointmentConfirmation ?? "",
              )
                ? (record as Booking).appointmentConfirmation
                : "pending",
            }
          : {}),
      }));
    const accountAtWrite = activeAccount;
    // Client accounts may only create reservations through this generic collection write.
    // Sending their entire cached booking list can include stale server-owned fields and
    // make an unrelated new reservation fail as an attempted edit of an existing booking.
    const newBookingRecords =
      collection === "bookings" ? recordsCopy.filter((record) => !oldIds.has(record.id)) : [];
    const recordsToWrite =
      collection === "bookings" && deleteIds.length === 0 && newBookingRecords.length > 0
        ? newBookingRecords
        : recordsCopy;
    const deletionsToWrite = activeRole === "client" ? [] : deleteIds;
    const createdBookings = await writeRecords(
      collection,
      recordsToWrite,
      deletionsToWrite,
      targetStoreCode,
    );
    if (activeAccount !== accountAtWrite)
      throw new Error("Cambió la cuenta activa; vuelve a cargar los datos.");
    const newBookingIds = new Set(
      collection === "bookings" ? newBookingRecords.map((record) => record.id) : [],
    );
    if (
      newBookingIds.size > 0 &&
      deleteIds.length === 0 &&
      createdBookings.length === newBookingIds.size &&
      createdBookings.every((booking) => newBookingIds.has(booking.id))
    ) {
      if (writeRevision === snapshotRevision) {
        setSnapshot({
          ...snapshot,
          bookings: [
            ...snapshot.bookings.filter((booking) => !newBookingIds.has(booking.id)),
            ...createdBookings,
          ],
        });
      }
      return;
    }
    const result = await request<{ data: CloudSnapshot; stores: Store[] }>(
      "GET",
      undefined,
      targetStoreCode,
    );
    if (!result.data || !Array.isArray(result.stores))
      throw new Error("Se devolvió una respuesta incompleta.");
    if (writeRevision !== snapshotRevision) return;
    availableStores = result.stores;
    setSnapshot(result.data);
  } finally {
    activeCloudWrites -= 1;
    if (writeRevision === snapshotRevision) snapshotRevision += 1;
  }
}

export function getCurrentStoreCode() {
  return storeCode;
}

export function getAvailableStores() {
  return availableStores;
}

export async function selectStore(
  code: string,
  account: string,
  getToken?: () => Promise<string | undefined>,
) {
  const nextCode = code.trim().toUpperCase();
  if (!availableStores.some((store) => store.code === nextCode))
    throw new Error("No encontramos esa sucursal.");
  const accountKey = account.trim().toLowerCase();
  if (activeAccount !== accountKey)
    throw new Error("La sesión cambió. Recargá los datos antes de elegir una sucursal.");
  const sessionAtRequest = cloudSessionRevision;
  const result = await loadReservationStore(nextCode, getToken ?? tokenGetter, true);
  if (sessionAtRequest !== cloudSessionRevision || activeAccount !== accountKey)
    throw new Error("La sesión cambió mientras se cargaba la sucursal.");
  storeCode = nextCode;
  availableStores = result.stores;
  setSnapshot(result.data);
  return result;
}

export async function createStore(name: string, code: string) {
  if (!tokenGetter) throw new Error("Iniciá sesión como administrador para guardar una sucursal.");
  const previousCode = storeCode;
  const previousStore = availableStores.find((store) => store.code === previousCode);
  const response = await request<{ store: Store; previousCode: string }>("POST", {
    action: "create-store",
    store: { name, code: code.trim().toUpperCase() },
  });
  availableStores = [
    ...availableStores.filter(
      (store) => store.code !== response.previousCode && store.code !== response.store.code,
    ),
    { ...previousStore, ...response.store, logo: response.store.logo ?? previousStore?.logo },
  ].sort((a, b) => a.name.localeCompare(b.name, "es"));
  storeCode = response.store.code;
  if (previousCode && previousCode !== storeCode) {
    snapshot = {
      bookings: snapshot.bookings.map((booking) => ({ ...booking, storeCode })),
      professionals: snapshot.professionals.map((professional) => ({ ...professional, storeCode })),
    };
  }
  initialized = true;
  window.dispatchEvent(new Event("bookings:changed"));
  window.dispatchEvent(new Event("professionals:changed"));
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return response.store;
}

export async function saveAccountRole(role: AccountRole) {
  if (!tokenGetter || !activeAccount)
    throw new Error("Iniciá sesión antes de configurar tu cuenta.");
  const saved = await request<{ role: AccountRole; storeCode: string | null }>("POST", {
    action: "set-account-role",
    role,
  });
  storeCode = saved.storeCode ?? "";
  await bootstrapCloudData(activeAccount, tokenGetter, storeCode || undefined);
  return saved;
}

export async function updateStoreSettings(settings: StoreSettings) {
  if (!tokenGetter)
    throw new Error("Iniciá sesión como administrador para editar los datos de la sucursal.");
  const response = await request<{ code: string; settings: StoreSettings }>("POST", {
    action: "update-store-settings",
    settings,
  });
  availableStores = availableStores.map((store) =>
    store.code === response.code ? { ...store, settings: response.settings } : store,
  );
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return response.settings;
}

export async function updateStorePricingSettings(
  pricing: Pick<StoreSettings, "discountCoupons" | "paymentPriceAdjustments">,
) {
  if (!tokenGetter)
    throw new Error("Iniciá sesión como administrador para editar precios y descuentos.");
  const response = await request<{ code: string; settings: StoreSettings }>("POST", {
    action: "update-store-pricing",
    pricing,
  });
  availableStores = availableStores.map((store) =>
    store.code === response.code ? { ...store, settings: response.settings } : store,
  );
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return response.settings;
}

export async function validateStoreCoupon(code: string, requestedStoreCode: string) {
  return request<{
    valid: boolean;
    storeCode: string;
    coupon?: StoreDiscountCoupon;
    activeCoupons: StoreDiscountCoupon[];
  }>("POST", { action: "validate-store-coupon", code }, requestedStoreCode);
}

export async function updateStoreLogo(logo: string) {
  if (!tokenGetter)
    throw new Error("Iniciá sesión como administrador para editar el logo de la sucursal.");
  const response = await request<{ code: string; logo: string }>("POST", {
    action: "update-store-logo",
    logo,
  });
  availableStores = availableStores.map((store) =>
    store.code === response.code ? { ...store, logo: response.logo } : store,
  );
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return response.logo;
}

export async function updateStoreProfile(profile: {
  contact: StoreContactSettings;
  description: string;
  googleMapsUrl: string;
  googleReviewUrl: string;
  coverImage: string;
}) {
  if (!tokenGetter)
    throw new Error("Iniciá sesión como administrador para editar el perfil de la sucursal.");
  const response = await request<{ code: string; settings: StoreSettings }>("POST", {
    action: "update-store-profile",
    profile,
  });
  availableStores = availableStores.map((store) =>
    store.code === response.code ? { ...store, settings: response.settings } : store,
  );
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return response.settings;
}

export async function updateStoreContact(contact: StoreContactSettings) {
  if (!tokenGetter)
    throw new Error("Iniciá sesión como administrador para editar los datos de contacto.");
  const response = await request<{ code: string; settings: StoreSettings }>("POST", {
    action: "update-store-contact",
    contact,
  });
  availableStores = availableStores.map((store) =>
    store.code === response.code ? { ...store, settings: response.settings } : store,
  );
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return response.settings;
}

export async function getClientProfile() {
  return request<ClientProfile>("POST", { action: "get-client-profile" });
}

export async function saveClientProfile(phone: string) {
  return request<ClientProfile>("POST", { action: "save-client-profile", phone });
}

export async function getClientBookings() {
  return request<ClientBookings>("POST", { action: "get-client-bookings" });
}

export async function uploadBookingReceipt(bookingId: string, file: File) {
  if (!tokenGetter) throw new Error("Iniciá sesión como administrador para adjuntar un remito.");
  if (file.size > MAX_BOOKING_RECEIPT_SIZE) throw new Error("El PDF no puede superar los 3 MB.");
  if (file.type && file.type !== "application/pdf") throw new Error("El archivo debe ser un PDF.");

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("No se pudo leer el archivo PDF."));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo PDF."));
    reader.readAsDataURL(file);
  });
  const pdfBase64 = dataUrl.split(",", 2)[1];
  if (!pdfBase64) throw new Error("No se pudo preparar el archivo PDF.");

  const result = await request<{
    booking: { id: string; receiptAttached: true; receiptFileName: string };
  }>("POST", {
    action: "upload-booking-receipt",
    bookingId,
    fileName: file.name,
    pdfBase64,
  });
  const updatedBooking = snapshot.bookings.find((booking) => booking.id === bookingId);
  if (updatedBooking) {
    setSnapshot({
      ...snapshot,
      bookings: snapshot.bookings.map((booking) =>
        booking.id === bookingId ? { ...booking, ...result.booking } : booking,
      ),
    });
  }
  return result.booking;
}

export async function downloadBookingReceipt(bookingId: string) {
  const result = await request<{
    fileName: string;
    contentType: "application/pdf";
    pdfBase64: string;
  }>("POST", { action: "get-booking-receipt", bookingId });
  const bytes = Uint8Array.from(atob(result.pdfBase64), (character) => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: result.contentType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = result.fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function getNotifications() {
  return request<{ notifications: BookingNotification[]; newForPrompt: BookingNotification[] }>(
    "POST",
    { action: "get-notifications" },
  );
}

export async function getBrowserPushConfig() {
  return request<{ enabled: boolean; publicKey: string }>("POST", {
    action: "get-push-config",
  });
}

export async function getBrowserPushSubscription(endpoint: string) {
  return request<{ subscribed: boolean }>("POST", {
    action: "get-push-subscription",
    endpoint,
  });
}

export async function saveBrowserPushSubscription(subscription: PushSubscriptionJSON) {
  return request<{ ok: boolean }>("POST", {
    action: "save-push-subscription",
    subscription,
  });
}

export async function deleteBrowserPushSubscription(endpoint: string) {
  return request<{ ok: boolean }>("POST", {
    action: "delete-push-subscription",
    endpoint,
  });
}

export async function notificationBookingExists(notificationId: string) {
  return request<{ exists: boolean }>("POST", {
    action: "check-notification-booking",
    notificationId,
  });
}

export async function setNotificationRead(notificationId: string, read: boolean) {
  return request<{ ok: boolean }>("POST", {
    action: "set-notification-read",
    notificationId,
    read,
  });
}

export async function deleteNotification(notificationId: string) {
  return request<{ ok: boolean }>("POST", { action: "delete-notification", notificationId });
}

export async function deleteAllNotifications() {
  return request<{ ok: boolean }>("POST", { action: "delete-all-notifications" });
}

export async function confirmClientBooking(bookingId: string) {
  return request<{ booking: Booking }>("POST", { action: "confirm-client-booking", bookingId });
}

export async function reportClientPayment(bookingId: string) {
  return request<{ booking: Booking }>("POST", { action: "report-client-payment", bookingId });
}

export async function acknowledgeClientPaymentNotPaid(bookingId: string) {
  return request<{ booking: Booking }>("POST", {
    action: "acknowledge-client-payment-not-paid",
    bookingId,
  });
}

export async function cancelClientPayment(
  bookingId: string,
  refundDestinationType?: "cbu" | "alias",
  refundDestination?: string,
) {
  return request<{ booking: Booking; cancellationStatus: "requested" }>("POST", {
    action: "cancel-client-payment",
    bookingId,
    refundDestinationType,
    refundDestination,
  });
}

export async function confirmBookingRefund(bookingId: string) {
  const result = await request<{ booking: Booking }>("POST", {
    action: "admin-confirm-booking-refund",
    bookingId,
  });
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((item) => (item.id === bookingId ? result.booking : item)),
  });
  return result;
}

export async function updateAdminBooking(bookingId: string, patch: Partial<Booking>) {
  const result = await request<{ booking: Booking }>("POST", {
    action: "admin-update-booking",
    bookingId,
    patch,
  });
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((item) => (item.id === bookingId ? result.booking : item)),
  });
  return result;
}

export async function updateClientPaymentMethod(
  bookingId: string,
  paymentMethod: NonNullable<Booking["customer"]["paymentMethod"]>,
) {
  return request<{ booking: Booking }>("POST", {
    action: "update-client-payment-method",
    bookingId,
    paymentMethod,
  });
}

export async function createClientBookingPaymentPreference(bookingId: string) {
  return request<{ initPoint: string }>("POST", {
    action: "create-client-booking-payment-preference",
    bookingId,
  });
}

export async function updateClientBooking(
  bookingId: string,
  changes: { barberId: string; serviceIds: string[]; date: string; time: string },
) {
  return request<{ booking: Booking }>("POST", {
    action: "update-client-booking",
    bookingId,
    ...changes,
  });
}

export async function cancelClientBooking(bookingId: string) {
  return request<{ booking: Booking }>("POST", { action: "cancel-client-booking", bookingId });
}

export async function archiveBooking(bookingId: string) {
  const result = await request<{ booking: Booking }>("POST", {
    action: "archive-booking",
    bookingId,
  });
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((item) => (item.id === bookingId ? result.booking : item)),
  });
  return result;
}

export async function archiveBookings(bookingIds: string[]) {
  const result = await request<{ bookings: Booking[]; failedCount: number }>("POST", {
    action: "archive-bookings",
    bookingIds,
  });
  const updatedById = new Map(result.bookings.map((booking) => [booking.id, booking]));
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((booking) => updatedById.get(booking.id) ?? booking),
  });
  return result;
}

export async function restoreArchivedBooking(bookingId: string) {
  const result = await request<{ booking: Booking }>("POST", {
    action: "restore-archived-booking",
    bookingId,
  });
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((item) => (item.id === bookingId ? result.booking : item)),
  });
  return result;
}

export async function restoreArchivedBookings(bookingIds: string[]) {
  const result = await request<{ bookings: Booking[]; failedCount: number }>("POST", {
    action: "restore-archived-bookings",
    bookingIds,
  });
  const updatedById = new Map(result.bookings.map((booking) => [booking.id, booking]));
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((booking) => updatedById.get(booking.id) ?? booking),
  });
  return result;
}

export async function permanentlyDeleteArchivedBooking(bookingId: string) {
  const result = await request<{ ok: boolean; booking: Booking }>("POST", {
    action: "permanently-delete-archived-booking",
    bookingId,
  });
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((item) => (item.id === bookingId ? result.booking : item)),
  });
  return result;
}

export async function permanentlyDeleteArchivedBookings(bookingIds: string[]) {
  const result = await request<{ bookings: Booking[]; failedCount: number }>("POST", {
    action: "permanently-delete-archived-bookings",
    bookingIds,
  });
  const updatedById = new Map(result.bookings.map((booking) => [booking.id, booking]));
  setSnapshot({
    ...snapshot,
    bookings: snapshot.bookings.map((booking) => updatedById.get(booking.id) ?? booking),
  });
  return result;
}

export async function getStoreMercadoPagoCredentials() {
  return request<StoreMercadoPagoCredentials>("POST", { action: "get-store-payment-credentials" });
}

export async function saveStoreMercadoPagoCredentials(publicKey: string, accessToken: string) {
  const saved = await request<StoreMercadoPagoCredentials>("POST", {
    action: "save-store-payment-credentials",
    publicKey,
    accessToken,
  });
  const currentStoreCode = getCurrentStoreCode();
  availableStores = availableStores.map((store) =>
    store.code === currentStoreCode
      ? {
          ...store,
          mercadoPagoConfigured: saved.publicKeyConfigured && saved.accessTokenConfigured,
        }
      : store,
  );
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return saved;
}

export async function createSubscriptionCheckout(planId: string, promoCode?: string) {
  if (!tokenGetter) throw new Error("Iniciá sesión como administrador para contratar un plan.");
  return request<{ checkoutUrl: string; purchaseId: string }>("POST", {
    action: "create-subscription-checkout",
    planId,
    promoCode,
  });
}

export async function redeemSubscriptionPromo(code: string, planId: string) {
  if (!tokenGetter) throw new Error("Iniciá sesión como administrador para canjear una promoción.");
  return request<{ expiresAt?: string; planLabel: string; discountPercent: number }>("POST", {
    action: "redeem-subscription-promo",
    code,
    planId,
  });
}

export async function verifySubscriptionPayment(purchaseId: string) {
  if (!tokenGetter) throw new Error("Iniciá sesión como administrador para verificar el pago.");
  return request<{ approved: boolean; expiresAt?: string | null }>("POST", {
    action: "verify-subscription-payment",
    purchaseId,
  });
}

export async function failSubscriptionPayment(purchaseId: string) {
  if (!tokenGetter) throw new Error("Iniciá sesión como administrador para revisar el pago.");
  return request<{ approved: boolean; retryPromoAvailable: boolean }>("POST", {
    action: "fail-subscription-payment",
    purchaseId,
  });
}

export async function cancelPendingBooking(
  bookingId: string,
  cancellationToken: string,
  requestedStoreCode?: string,
) {
  return request<{ ok: boolean }>(
    "POST",
    { action: "cancel-pending-booking", bookingId, cancellationToken },
    requestedStoreCode,
  );
}

export function getCachedReservationStore(storeCode: string) {
  const cached = reservationStoreCache.get(storeCode.trim().toUpperCase());
  if (!cached?.result || Date.now() - cached.loadedAt > 30_000) return undefined;
  return cached.result;
}

export function loadReservationStore(
  storeCode: string,
  getToken?: () => Promise<string | undefined>,
  forceRefresh = false,
) {
  const normalizedCode = storeCode.trim().toUpperCase();
  const cached = reservationStoreCache.get(normalizedCode);
  if (!forceRefresh && cached && cached.result && Date.now() - cached.loadedAt <= 30_000) {
    return Promise.resolve(cached.result);
  }
  if (cached && !cached.result) return cached.promise;

  const promise = (async (): Promise<ReservationStoreResult> => {
    const token = await getToken?.();
    const response = await fetch("/api/data", {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "X-Store-Code": normalizedCode,
      },
      cache: "no-store",
    });
    const result = (await response.json()) as {
      data?: CloudSnapshot;
      stores?: Store[];
      error?: string;
    };
    if (!response.ok) throw new Error(result.error || "No se pudo cargar la sucursal elegida.");
    if (
      !result.data ||
      !Array.isArray(result.data.professionals) ||
      !Array.isArray(result.data.bookings) ||
      !Array.isArray(result.stores)
    ) {
      throw new Error("No se recibieron los datos de la sucursal elegida.");
    }
    return { data: result.data, stores: result.stores };
  })();

  reservationStoreCache.set(normalizedCode, { promise, result: null, loadedAt: 0 });
  void promise.then(
    (result) => {
      if (reservationStoreCache.get(normalizedCode)?.promise === promise) {
        reservationStoreCache.set(normalizedCode, { promise, result, loadedAt: Date.now() });
      }
    },
    () => {
      if (reservationStoreCache.get(normalizedCode)?.promise === promise) {
        reservationStoreCache.delete(normalizedCode);
      }
    },
  );
  return promise;
}

export async function createPublicBooking(
  storeCode: string,
  booking: Omit<Booking, "id" | "createdAt">,
) {
  const normalizedStoreCode = storeCode.trim().toUpperCase();
  const createdBooking: Booking = {
    ...booking,
    id: crypto.randomUUID(),
    ...(booking.status === "pending-payment" ||
    booking.customer.paymentMethod === "tarjeta o mercado pago"
      ? { cancellationToken: crypto.randomUUID() }
      : {}),
    storeCode: normalizedStoreCode,
    createdAt: new Date().toISOString(),
  };
  const response = await fetch("/api/data", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Store-Code": normalizedStoreCode,
    },
    body: JSON.stringify({ action: "guest-booking", booking: createdBooking }),
    cache: "no-store",
  });
  const result = (await response.json()) as { error?: string; booking?: Booking };
  if (!response.ok) throw new Error(result.error || "No se pudo guardar el turno.");
  return result.booking ?? createdBooking;
}

export async function claimBookingSlot(
  storeCode: string,
  booking: Pick<Booking, "barberId" | "serviceIds" | "date" | "time" | "duration">,
  holdId: string,
) {
  return request<{ holdId: string; expiresAt: string }>(
    "POST",
    { action: "claim-booking-slot", ...booking, holdId },
    storeCode,
  );
}

export async function releaseBookingSlot(storeCode: string, holdId: string) {
  return request<{ ok: boolean }>("POST", { action: "release-booking-slot", holdId }, storeCode);
}

export async function releaseStoredReservationSlotHold() {
  if (typeof window === "undefined") return;
  const saved = window.sessionStorage.getItem(RESERVATION_SLOT_HOLD_SESSION_KEY);
  if (!saved) return;

  let hold: { holdId?: string; storeCode?: string };
  try {
    hold = JSON.parse(saved) as { holdId?: string; storeCode?: string };
  } catch {
    window.sessionStorage.removeItem(RESERVATION_SLOT_HOLD_SESSION_KEY);
    return;
  }
  if (
    typeof hold.holdId !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(hold.holdId) ||
    typeof hold.storeCode !== "string" ||
    !hold.storeCode
  ) {
    window.sessionStorage.removeItem(RESERVATION_SLOT_HOLD_SESSION_KEY);
    return;
  }

  await releaseBookingSlot(hold.storeCode, hold.holdId);
  window.sessionStorage.removeItem(RESERVATION_SLOT_HOLD_SESSION_KEY);
}

export async function releaseBookingSlotOnPageExit(storeCode: string, holdId: string) {
  const normalizedStoreCode = storeCode.trim().toUpperCase();
  const response = await fetch("/api/data", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Store-Code": normalizedStoreCode,
    },
    body: JSON.stringify({ action: "release-booking-slot", holdId }),
    cache: "no-store",
    keepalive: true,
  });
  if (!response.ok) {
    const result = (await response.json()) as { error?: string };
    throw new Error(result.error || "No se pudo liberar el horario.");
  }
}

export async function getBookingSlotHolds(storeCode: string, barberId: string, date: string) {
  const result = await request<{ holds: BookingSlotHold[] }>(
    "POST",
    { action: "get-booking-slot-holds", barberId, date },
    storeCode,
    undefined,
    false,
  );
  return result.holds;
}

export async function updateStoreCancellationPolicy(policy: StoreCancellationPolicy) {
  if (!tokenGetter)
    throw new Error("Iniciá sesión como administrador para editar las políticas de cancelación.");
  const response = await request<{ code: string; settings: StoreSettings }>("POST", {
    action: "update-store-cancellation-policy",
    policy,
  });
  availableStores = availableStores.map((store) =>
    store.code === response.code ? { ...store, settings: response.settings } : store,
  );
  window.dispatchEvent(new Event("mi-turno-ya:store-changed"));
  return response.settings;
}

export async function updateStoreReceiptSetting(acceptsReceipts: boolean) {
  if (!tokenGetter)
    throw new Error("Iniciá sesión como administrador para modificar la configuración de recibos.");
  const response = await request<{ code: string; acceptsReceipts: boolean }>("POST", {
    action: "update-store-receipt-setting",
    acceptsReceipts,
  });
  availableStores = availableStores.map((store) =>
    store.code === response.code
      ? { ...store, settings: { ...store.settings, acceptsReceipts: response.acceptsReceipts } }
      : store,
  );
  return response.acceptsReceipts;
}
