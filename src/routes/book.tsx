import { createFileRoute, Link, redirect, useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Star,
  Clock,
  Calendar as CalIcon,
  LoaderCircle,
  Briefcase,
  User,
  Copy,
  ExternalLink,
  type LucideIcon,
} from "lucide-react";
import { addDays, format, isBefore, isSameDay, parseISO, startOfToday } from "date-fns";
import { es } from "date-fns/locale";

import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { normalizeWhatsappNumber } from "@/lib/utils";
import {
  adjustedServicePrice,
  calculateBookingPrice,
  couponForCode,
  normalizeCouponCode,
  paymentAdjustmentFor,
} from "@/lib/pricing";

import { bookingStore, type Booking, type Customer } from "@/lib/booking-store";
import {
  type Professional,
  formatDuration,
  getAvailableSlotCapacities,
  getServiceDurationForDate,
  getServiceRangesForDate,
  getScheduleForDate,
  generateSlotsFromSchedule,
  isProfessionalAvailableOnDate,
} from "@/lib/professional-store";
import { useAppAuth } from "@/lib/auth-context";
import {
  bootstrapCloudData,
  createPublicBooking,
  getAvailableStores,
  getClientProfile,
  getCloudRecords,
  getCurrentStoreCode,
  isCloudInitialized,
  isCloudReady,
  claimBookingSlot,
  getBookingSlotHolds,
  loadReservationStore,
  releaseBookingSlot,
  releaseBookingSlotOnPageExit,
  RESERVATION_SLOT_HOLD_SESSION_KEY,
  selectStore,
  validateStoreCoupon,
  type BookingSlotHold,
  type StoreDiscountCoupon,
  type Store,
} from "@/lib/cloud-sync";
import { noIndexMeta } from "@/lib/seo";

export const Route = createFileRoute("/book")({
  head: () => ({ meta: [noIndexMeta] }),
  beforeLoad: () => {
    throw redirect({ to: "/reserva" });
  },
});

const STEPS = ["Datos", "Profesional", "Servicios", "Horarios", "Confirmar"] as const;
type ReservationStep = 0 | 1 | 2 | 3 | 4;
const STEP_PATHS = {
  0: "/reserva",
  1: "/reserva/profesional",
  2: "/reserva/servicios",
  3: "/reserva/horario",
  4: "/reserva/confirmacion",
} as const;
const STEP_BY_PATH: Record<string, ReservationStep> = {
  "/reserva": 0,
  "/reserva/profesional": 1,
  "/reserva/servicios": 2,
  "/reserva/horario": 3,
  "/reserva/confirmacion": 4,
};
const STEP_SEGMENTS = ["", "profesional", "servicios", "horario", "confirmacion"] as const;
const BOOKING_SLOT_HOLD_DURATION_MS = 5 * 60 * 1000;
const STEP_BY_SEGMENT: Record<string, ReservationStep> = {
  "": 0,
  profesional: 1,
  servicios: 2,
  horario: 3,
  confirmacion: 4,
};

function slugifyStoreName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function storeSlugFromPath(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] !== "reserva" || segments.length < 2) return "";
  return ["profesional", "servicios", "horario", "confirmacion"].includes(segments[1])
    ? ""
    : segments[1];
}

function storeCodeFromPath(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] !== "reserva" || segments.length < 3) return "";
  return STEP_BY_SEGMENT[segments[2]] === undefined ? segments[2].toUpperCase() : "";
}

function reservationStepPath(step: number, storeSlug = "", storeCode = "") {
  if (storeSlug) {
    const branchPath = storeCode
      ? `/reserva/${storeSlug}/${encodeURIComponent(storeCode.toUpperCase())}`
      : `/reserva/${storeSlug}`;
    return `${branchPath}${STEP_SEGMENTS[step] ? `/${STEP_SEGMENTS[step]}` : ""}`;
  }
  return STEP_PATHS[step as keyof typeof STEP_PATHS];
}

function stepForPath(pathname: string) {
  const staticStep = STEP_BY_PATH[pathname];
  if (staticStep !== undefined) return staticStep;
  if (!storeSlugFromPath(pathname)) return undefined;
  const lastSegment = pathname.split("/").filter(Boolean).at(-1) ?? "";
  return STEP_BY_SEGMENT[lastSegment] ?? 0;
}

function useReservationFavicon(storeLogo?: string) {
  useEffect(() => {
    const favicons = Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]'),
    );
    if (!favicons.length) return;

    const originals = favicons.map((favicon) => ({
      favicon,
      href: favicon.getAttribute("href"),
      type: favicon.getAttribute("type"),
      sizes: favicon.getAttribute("sizes"),
    }));
    if (storeLogo)
      favicons.forEach((favicon) => {
        favicon.setAttribute("href", storeLogo);
        favicon.removeAttribute("type");
        favicon.removeAttribute("sizes");
      });

    return () => {
      originals.forEach(({ favicon, href, type, sizes }) => {
        if (href === null) favicon.removeAttribute("href");
        else favicon.setAttribute("href", href);
        if (type === null) favicon.removeAttribute("type");
        else favicon.setAttribute("type", type);
        if (sizes === null) favicon.removeAttribute("sizes");
        else favicon.setAttribute("sizes", sizes);
      });
    };
  }, [storeLogo]);
}

const EMPTY_CUSTOMER: Customer = {
  fullName: "",
  phone: "",
  email: "",
  paymentMethod: undefined,
  notes: "",
};

function paymentMethodLabel(paymentMethod: Customer["paymentMethod"] | undefined) {
  switch (paymentMethod) {
    case "efectivo":
      return "Efectivo";
    case "transferencia":
      return "Transferencia Bancaria";
    case "tarjeta o mercado pago":
      return "Tarjeta o MercadoPago";
    default:
      return "Sin seleccionar";
  }
}

type ReservationResult = {
  kind: "confirmed" | "payment-success" | "payment-pending" | "payment-failure";
  date: string;
  time: string;
  totalPrice?: number;
  paymentMethod?: Customer["paymentMethod"];
};

const PENDING_PAYMENT_SESSION_KEY = "mi-turno-ya:pending-payment-booking";
const SELECTED_STORE_SESSION_KEY = "mi-turno-ya:selected-booking-store";
const RESERVATION_DRAFT_SESSION_KEY = "mi-turno-ya:reservation-draft";
function getReservationSlotTimestamp(date: Date, time: string) {
  return Date.parse(`${format(date, "yyyy-MM-dd")}T${time}:00-03:00`);
}

function reservationSlotKey(
  storeCode: string,
  barberId: string,
  date: string,
  duration: number,
  time: string,
) {
  return [storeCode, barberId, date, duration, time].join(":");
}

function readReservationSlotHold() {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.sessionStorage.getItem(RESERVATION_SLOT_HOLD_SESSION_KEY);
    if (!saved) return null;
    const hold = JSON.parse(saved) as {
      holdId?: string;
      storeCode?: string;
      barberId?: string;
      date?: string;
      time?: string;
      duration?: number;
    };
    if (
      typeof hold.holdId === "string" &&
      /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(hold.holdId) &&
      typeof hold.storeCode === "string" &&
      hold.storeCode
    ) {
      return {
        holdId: hold.holdId,
        storeCode: hold.storeCode,
        barberId: hold.barberId,
        date: hold.date,
        time: hold.time,
        duration: hold.duration,
      };
    }
  } catch {
    clearStoredReservationSlotHold();
  }
  return null;
}

function saveReservationSlotHold(
  holdId: string,
  storeCode: string,
  barberId: string,
  date: string,
  time: string,
  duration: number,
) {
  try {
    window.sessionStorage.setItem(
      RESERVATION_SLOT_HOLD_SESSION_KEY,
      JSON.stringify({ holdId, storeCode, barberId, date, time, duration }),
    );
  } catch (error) {
    console.error("No se pudo guardar la reserva temporal en esta sesión", error);
  }
}

function clearStoredReservationSlotHold() {
  try {
    window.sessionStorage.removeItem(RESERVATION_SLOT_HOLD_SESSION_KEY);
  } catch (error) {
    console.error("No se pudo limpiar la reserva temporal de esta sesión", error);
  }
}

export function BookPage() {
  const auth = useAppAuth();
  const { isAuthenticated, isLoading, role, user } = auth;
  const wasAuthenticated = useRef(isAuthenticated);
  const location = useLocation();
  const routeStoreSlug = storeSlugFromPath(location.pathname);
  const routeStoreCode = storeCodeFromPath(location.pathname);
  const initialStep = stepForPath(location.pathname) ?? 0;
  const [accountStoreCode] = useState(getCurrentStoreCode());
  const [step, setStep] = useState<number>(Number(initialStep));
  const [stepError, setStepError] = useState<string | null>(null);
  const [confirmingBooking, setConfirmingBooking] = useState(false);
  const [startingPayment, setStartingPayment] = useState(false);
  const [paymentDialog, setPaymentDialog] = useState<"transfer" | null>(null);
  const [pendingTransferReturn, setPendingTransferReturn] = useState<Pick<
    ReservationResult,
    "date" | "time" | "totalPrice"
  > | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [reservationResult, setReservationResult] = useState<ReservationResult | null>(null);
  const [stores, setStores] = useState<Store[]>(getAvailableStores());
  const [reservationProfessionals, setReservationProfessionals] = useState<Professional[]>(
    getCloudRecords("professionals"),
  );
  const [reservationBookings, setReservationBookings] = useState<Booking[]>(
    getCloudRecords("bookings"),
  );
  const [selectedStoreCode, setSelectedStoreCode] = useState(getCurrentStoreCode());
  const [storeSelectionHydrated, setStoreSelectionHydrated] = useState(false);
  const [cloudDataReady, setCloudDataReady] = useState(isCloudInitialized);
  const [storePickerOpen, setStorePickerOpen] = useState(false);
  const [storeSearch, setStoreSearch] = useState("");
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeSelectionPending, setStoreSelectionPending] = useState(false);
  const loadedReservationStoreCode = useRef(isCloudInitialized() ? getCurrentStoreCode() : "");
  const navigate = useNavigate();
  const paymentReturn = new URLSearchParams(location.searchStr).get("payment");

  const [customer, setCustomer] = useState<Customer>(EMPTY_CUSTOMER);
  const [reservationDraftHydrated, setReservationDraftHydrated] = useState(false);
  const [clientProfileLoaded, setClientProfileLoaded] = useState(false);
  const [clientIdentityLoaded, setClientIdentityLoaded] = useState(false);
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [barberId, setBarberId] = useState("");
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [date, setDate] = useState<Date | null>(null);
  const [time, setTime] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCouponCode, setAppliedCouponCode] = useState("");
  const [couponError, setCouponError] = useState("");
  const [verifiedCoupon, setVerifiedCoupon] = useState<StoreDiscountCoupon | null>(null);
  const [couponStoreCode, setCouponStoreCode] = useState("");
  const [serverActiveCoupons, setServerActiveCoupons] = useState<StoreDiscountCoupon[] | null>(
    null,
  );
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [claimingSlot, setClaimingSlot] = useState(false);
  const [claimingSlotTime, setClaimingSlotTime] = useState<string | null>(null);
  const [blockedSlotKeys, setBlockedSlotKeys] = useState<Set<string>>(() => new Set());
  const [reservationSlotHolds, setReservationSlotHolds] = useState<BookingSlotHold[]>([]);
  const [slotHoldsLoadedKey, setSlotHoldsLoadedKey] = useState("");
  const [slotHoldsError, setSlotHoldsError] = useState("");
  const slotHoldRef = useRef<{
    holdId: string;
    storeCode: string;
    barberId: string;
    date: string;
    time: string;
    duration: number;
  } | null>(null);
  const slotClaimInFlight = useRef(false);

  useEffect(() => {
    let releaseStarted = false;
    const releaseHold = () => {
      if (releaseStarted) return;
      releaseStarted = true;
      const hold = slotHoldRef.current ?? readReservationSlotHold();
      if (hold) {
        slotHoldRef.current = null;
        void releaseBookingSlotOnPageExit(hold.storeCode, hold.holdId).catch((error: unknown) => {
          console.error("No se pudo liberar el horario reservado al salir de la reserva", error);
        });
      }
      clearStoredReservationSlotHold();
    };
    window.addEventListener("pagehide", releaseHold);
    return () => {
      window.removeEventListener("pagehide", releaseHold);
      releaseHold();
    };
  }, []);

  useEffect(() => {
    if (step !== 3 && step !== 4) return;
    const refreshTime = () => setCurrentTime(Date.now());
    refreshTime();
    const intervalId = window.setInterval(refreshTime, 1000);
    window.addEventListener("focus", refreshTime);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshTime);
    };
  }, [step]);

  useEffect(() => {
    if (!reservationDraftHydrated) return;
    if (role !== "client") {
      setClientProfileLoaded(true);
      setClientIdentityLoaded(true);
      return;
    }
    setClientProfileLoaded(false);
    setClientIdentityLoaded(false);
    if (user) {
      const accountName = [user.givenName, user.familyName].filter(Boolean).join(" ");
      setCustomer((current) => ({
        ...current,
        fullName: current.fullName || accountName,
        email: current.email || user.email || "",
      }));
      setClientIdentityLoaded(true);
    } else if (!isLoading && !isAuthenticated) {
      setClientIdentityLoaded(true);
    }

    let cancelled = false;
    void getClientProfile()
      .then((profile) => {
        if (cancelled) return;
        const accountEmail = user?.email?.trim().toLowerCase();
        const previousBookingPhone = bookingStore
          .all()
          .find((booking) => booking.customer.email.trim().toLowerCase() === accountEmail)
          ?.customer.phone;
        setCustomer((current) =>
          current.phone
            ? current
            : { ...current, phone: profile.phone || previousBookingPhone || "" },
        );
      })
      .catch(() => {
        if (cancelled) return;
        const accountEmail = user?.email?.trim().toLowerCase();
        const previousBookingPhone = bookingStore
          .all()
          .find((booking) => booking.customer.email.trim().toLowerCase() === accountEmail)
          ?.customer.phone;
        setCustomer((current) =>
          current.phone ? current : { ...current, phone: previousBookingPhone || "" },
        );
      })
      .finally(() => {
        if (!cancelled) setClientProfileLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isAuthenticated,
    isLoading,
    profileReloadKey,
    reservationDraftHydrated,
    role,
    user,
    user?.email,
    user?.familyName,
    user?.givenName,
  ]);

  useEffect(() => {
    const reloadStores = () => {
      setStores(getAvailableStores());
      setSelectedStoreCode((currentCode) => currentCode || getCurrentStoreCode());
      setCloudDataReady(true);
    };
    window.addEventListener("mi-turno-ya:cloud-ready", reloadStores);
    window.addEventListener("mi-turno-ya:store-changed", reloadStores);
    return () => {
      window.removeEventListener("mi-turno-ya:cloud-ready", reloadStores);
      window.removeEventListener("mi-turno-ya:store-changed", reloadStores);
    };
  }, []);

  useEffect(() => {
    const savedStoreCode = window.sessionStorage.getItem(SELECTED_STORE_SESSION_KEY);
    if (savedStoreCode) setSelectedStoreCode(savedStoreCode);
    setStoreSelectionHydrated(true);
  }, []);

  useEffect(() => {
    try {
      const savedDraft = window.sessionStorage.getItem(RESERVATION_DRAFT_SESSION_KEY);
      if (savedDraft) {
        const draft = JSON.parse(savedDraft) as {
          customer?: Partial<Customer>;
          barberId?: string;
          serviceIds?: string[];
          date?: string | null;
          time?: string;
        };
        if (draft.customer && typeof draft.customer === "object") {
          const paymentMethod = ["efectivo", "transferencia", "tarjeta o mercado pago"].includes(
            String(draft.customer.paymentMethod),
          )
            ? draft.customer.paymentMethod
            : undefined;
          setCustomer({
            ...EMPTY_CUSTOMER,
            ...draft.customer,
            paymentMethod,
          });
        }
        if (typeof draft.barberId === "string") setBarberId(draft.barberId);
        if (Array.isArray(draft.serviceIds))
          setServiceIds(draft.serviceIds.filter((id): id is string => typeof id === "string"));
        if (typeof draft.date === "string") {
          const restoredDate = parseISO(draft.date);
          if (!Number.isNaN(restoredDate.getTime())) setDate(restoredDate);
        }
        if (typeof draft.time === "string") setTime(draft.time);
      }
    } catch {
      window.sessionStorage.removeItem(RESERVATION_DRAFT_SESSION_KEY);
    } finally {
      setReservationDraftHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!reservationDraftHydrated) return;
    window.sessionStorage.setItem(
      RESERVATION_DRAFT_SESSION_KEY,
      JSON.stringify({
        customer,
        barberId,
        serviceIds,
        date: date ? format(date, "yyyy-MM-dd") : null,
        time,
      }),
    );
  }, [barberId, customer, date, reservationDraftHydrated, serviceIds, time]);

  useEffect(() => {
    if (!storeSelectionHydrated) return;
    if (selectedStoreCode) {
      window.sessionStorage.setItem(SELECTED_STORE_SESSION_KEY, selectedStoreCode);
    } else {
      window.sessionStorage.removeItem(SELECTED_STORE_SESSION_KEY);
    }
  }, [selectedStoreCode, storeSelectionHydrated]);

  useEffect(() => {
    if (!cloudDataReady) return;
    if (routeStoreSlug) {
      const branchFromUrl = routeStoreCode
        ? stores.find((store) => store.code === routeStoreCode)
        : stores.find((store) => slugifyStoreName(store.name) === routeStoreSlug);
      if (!branchFromUrl) {
        setStorePickerOpen(false);
        setStepError(null);
        return;
      }
      const branchIsActive = Boolean(
        branchFromUrl.subscriptionExpiresAt &&
        Date.parse(branchFromUrl.subscriptionExpiresAt) > Date.now(),
      );
      if (!branchIsActive) {
        setStorePickerOpen(false);
        setStepError(null);
        return;
      }
      if (branchFromUrl.code !== selectedStoreCode) {
        setSelectedStoreCode(branchFromUrl.code);
        setBarberId("");
        setServiceIds([]);
        setDate(null);
        setTime("");
        return;
      }
    }
    const currentCode = selectedStoreCode || getCurrentStoreCode();
    const currentStore = stores.find((store) => store.code === currentCode);
    const hasActiveStore = Boolean(
      currentStore?.subscriptionExpiresAt &&
      Date.parse(currentStore.subscriptionExpiresAt) > Date.now(),
    );

    if (currentStore && !hasActiveStore) setStorePickerOpen(false);

    if (hasActiveStore) {
      if (currentCode !== selectedStoreCode) setSelectedStoreCode(currentCode);
      setStepError(null);
      return;
    }

    if (selectedStoreCode) {
      setSelectedStoreCode("");
      setBarberId("");
      setServiceIds([]);
      setDate(null);
      setTime("");
    }
    const needsStore = !currentCode || !hasActiveStore;
    if (needsStore) {
      if (step !== 0) {
        setStep(0);
        void navigate({
          to: reservationStepPath(0, routeStoreSlug, routeStoreCode) as never,
          replace: true,
        });
      }
      setStepError(step > 0 ? "Elegí una sucursal para poder continuar con la reserva." : null);
    }
  }, [cloudDataReady, navigate, routeStoreCode, routeStoreSlug, selectedStoreCode, stores, step]);

  useEffect(() => {
    setCouponInput("");
    setAppliedCouponCode("");
    setCouponError("");
    setVerifiedCoupon(null);
    setCouponStoreCode("");
    setServerActiveCoupons(null);
  }, [selectedStoreCode]);

  useEffect(() => {
    if (!cloudDataReady || !selectedStoreCode) return;
    if (loadedReservationStoreCode.current === selectedStoreCode) return;
    let cancelled = false;
    setStoreLoading(true);
    void loadReservationStore(
      selectedStoreCode,
      isAuthenticated ? auth.getIdToken : undefined,
      true,
    )
      .then(({ data, stores: loadedStores }) => {
        if (cancelled) return;
        loadedReservationStoreCode.current = selectedStoreCode;
        setReservationProfessionals(data.professionals);
        setReservationBookings(data.bookings);
        setStores(loadedStores);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        toast.error(
          error instanceof Error ? error.message : "No se pudo cargar la sucursal elegida.",
        );
      })
      .finally(() => {
        if (!cancelled) setStoreLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [auth.getIdToken, cloudDataReady, isAuthenticated, selectedStoreCode]);

  const showReservationResult = useCallback(
    (result: ReservationResult) => {
      const currentStore = stores.find((store) => store.code === selectedStoreCode);
      setStep(4);
      setStepError(null);
      void navigate({
        to: reservationStepPath(
          4,
          slugifyStoreName(currentStore?.name ?? "") || routeStoreSlug,
          currentStore?.code ?? routeStoreCode,
        ) as never,
        replace: true,
      });
      setReservationResult(result);
    },
    [navigate, routeStoreCode, routeStoreSlug, selectedStoreCode, stores],
  );

  useEffect(() => {
    if (!paymentReturn || !storeSelectionHydrated || !cloudDataReady) return;
    let pendingPayment: {
      bookingId?: string;
      cancellationToken?: string;
      storeCode?: string;
      date?: string;
      time?: string;
      paymentMethod?: Customer["paymentMethod"];
      whatsappMessage?: string;
    } = {};
    try {
      const saved = window.localStorage.getItem(PENDING_PAYMENT_SESSION_KEY);
      if (saved) pendingPayment = JSON.parse(saved) as typeof pendingPayment;
    } catch {
      pendingPayment = {};
    }
    const paymentParams = new URLSearchParams(location.searchStr);
    const bookingId = paymentParams.get("booking_id") || pendingPayment.bookingId;
    const paymentId = paymentParams.get("payment_id") || paymentParams.get("collection_id");
    let cancelled = false;
    void (async () => {
      let resultKind: ReservationResult["kind"] =
        paymentReturn === "success" ? "payment-failure" : "payment-pending";
      let returnedBooking:
        | {
            date?: string;
            time?: string;
            totalPrice?: number;
            storeCode?: string;
          }
        | undefined;
      if (bookingId) {
        try {
          const response = await fetch("/api/data", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "verify-booking-payment",
              bookingId,
              ...(paymentId ? { paymentId } : {}),
            }),
            cache: "no-store",
          });
          const result = (await response.json()) as {
            approved?: boolean;
            error?: string;
            booking?: { date?: string; time?: string; totalPrice?: number; storeCode?: string };
          };
          returnedBooking = result.booking;
          if (response.ok && result.approved) resultKind = "payment-success";
          else resultKind = "payment-pending";
        } catch {
          resultKind = "payment-pending";
        }
      }
      if (cancelled) return;
      const returnStoreCode = returnedBooking?.storeCode || pendingPayment.storeCode;
      if (returnStoreCode) setSelectedStoreCode(returnStoreCode);
      if (resultKind !== "payment-pending")
        window.localStorage.removeItem(PENDING_PAYMENT_SESSION_KEY);
      showReservationResult({
        kind: resultKind,
        date: returnedBooking?.date || pendingPayment.date || "",
        time: returnedBooking?.time || pendingPayment.time || "",
        totalPrice: returnedBooking?.totalPrice ?? undefined,
        paymentMethod: pendingPayment.paymentMethod,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [
    cloudDataReady,
    location.searchStr,
    navigate,
    paymentReturn,
    showReservationResult,
    storeSelectionHydrated,
  ]);

  useEffect(() => {
    if ((step !== 3 && step !== 4) || !selectedStoreCode) return;
    let cancelled = false;
    let refreshInFlight = false;
    const refresh = () => {
      if (cancelled || document.hidden || refreshInFlight) return;
      refreshInFlight = true;
      void loadReservationStore(
        selectedStoreCode,
        isAuthenticated ? auth.getIdToken : undefined,
        true,
      )
        .then(({ data, stores: loadedStores }) => {
          if (cancelled) return;
          setReservationProfessionals(data.professionals);
          setReservationBookings(data.bookings);
          setStores(loadedStores);
        })
        .catch(() => undefined)
        .finally(() => {
          refreshInFlight = false;
        });
    };
    refresh();
    const intervalId = window.setInterval(refresh, 5000);
    const onVisibilityChange = () => {
      if (!document.hidden) refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [auth.getIdToken, isAuthenticated, selectedStoreCode, step]);

  const reservationDateKey = date ? format(date, "yyyy-MM-dd") : "";
  const slotHoldsQueryKey =
    step === 3 && selectedStoreCode && barberId && reservationDateKey
      ? `${selectedStoreCode}:${barberId}:${reservationDateKey}`
      : "";

  useEffect(() => {
    if (!slotHoldsQueryKey || !selectedStoreCode || !barberId || !reservationDateKey) {
      setReservationSlotHolds([]);
      setSlotHoldsLoadedKey("");
      setSlotHoldsError("");
      return;
    }

    setSlotHoldsError("");
    let cancelled = false;
    let refreshInFlight = false;
    const refresh = async () => {
      if (cancelled || document.hidden || refreshInFlight) return;
      refreshInFlight = true;
      try {
        const holds = await getBookingSlotHolds(selectedStoreCode, barberId, reservationDateKey);
        if (cancelled) return;
        setReservationSlotHolds(holds);
        setSlotHoldsLoadedKey(slotHoldsQueryKey);
        setSlotHoldsError("");
      } catch (error) {
        if (cancelled) return;
        setSlotHoldsError(
          error instanceof Error ? error.message : "No se pudo actualizar la disponibilidad.",
        );
      } finally {
        refreshInFlight = false;
      }
    };

    void refresh();
    const intervalId = window.setInterval(() => void refresh(), 1000);
    const onVisibilityChange = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener("focus", onVisibilityChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onVisibilityChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [barberId, reservationDateKey, selectedStoreCode, slotHoldsQueryKey]);

  const activeStores = stores.filter((store) =>
    Boolean(store.subscriptionExpiresAt && Date.parse(store.subscriptionExpiresAt) > Date.now()),
  );
  const routeStore = routeStoreSlug
    ? routeStoreCode
      ? stores.find((store) => store.code === routeStoreCode)
      : stores.find((store) => slugifyStoreName(store.name) === routeStoreSlug)
    : undefined;
  const currentReservationStoreCode =
    selectedStoreCode || getCurrentStoreCode() || accountStoreCode;
  const reservationStore = routeStoreSlug
    ? routeStore
    : stores.find((store) => store.code === currentReservationStoreCode);
  const inactiveStore =
    reservationStore &&
    !(
      reservationStore.subscriptionExpiresAt &&
      Date.parse(reservationStore.subscriptionExpiresAt) > Date.now()
    )
      ? reservationStore
      : undefined;
  const routeStoreUnavailable = Boolean(routeStoreSlug && !routeStore);
  const matchingStores = activeStores.filter((store) =>
    `${store.name} ${store.code}`.toLowerCase().includes(storeSearch.trim().toLowerCase()),
  );
  const selectedStore = activeStores.find((store) => store.code === selectedStoreCode);
  const storeSettings = selectedStore?.settings;
  const googleRating = storeSettings?.googleRating;
  const storeEmployees = reservationProfessionals
    .map((professional) => professional.name.trim())
    .filter(Boolean);

  useReservationFavicon(selectedStore?.logo);

  useEffect(() => {
    if (selectedStore && routeStoreSlug) document.title = selectedStore.name;
  }, [routeStoreSlug, selectedStore?.name]);

  useEffect(() => {
    if (!selectedStore || !location.pathname.startsWith("/reserva")) return;
    const canonicalPath = reservationStepPath(
      step,
      slugifyStoreName(selectedStore.name),
      selectedStore.code,
    );
    if (canonicalPath !== location.pathname) {
      void navigate({ to: canonicalPath as never, replace: true });
    }
  }, [location.pathname, navigate, routeStoreSlug, selectedStore, step]);

  useEffect(() => {
    if (
      customer.paymentMethod === "tarjeta o mercado pago" &&
      !selectedStore?.mercadoPagoConfigured
    ) {
      setCustomer((current) => ({ ...current, paymentMethod: undefined }));
    }
  }, [customer.paymentMethod, selectedStore?.mercadoPagoConfigured]);

  async function chooseStore(store: Store) {
    setStoreLoading(true);
    setStoreSelectionPending(true);
    try {
      if (store.code !== getCurrentStoreCode()) {
        const loadedStore = await selectStore(store.code, user?.email ?? "guest", auth.getIdToken);
        loadedReservationStoreCode.current = store.code;
        setReservationProfessionals(loadedStore.data.professionals);
        setReservationBookings(loadedStore.data.bookings);
        setStores(loadedStore.stores);
      }
      setSelectedStoreCode(store.code);
      setBarberId("");
      setServiceIds([]);
      setDate(null);
      setTime("");
      setCouponInput("");
      setAppliedCouponCode("");
      setCouponError("");
      setVerifiedCoupon(null);
      setCouponStoreCode("");
      setServerActiveCoupons(null);
      setStepError(null);
      toast.success(`Seleccionaste ${store.name}.`);
      void navigate({
        to: reservationStepPath(0, slugifyStoreName(store.name), store.code) as never,
        replace: true,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo cambiar de sucursal.");
    } finally {
      setStoreSelectionPending(false);
      setStoreLoading(false);
    }
  }

  async function saveBooking(input: Omit<Booking, "id" | "createdAt">) {
    const holdId = slotHoldRef.current?.holdId;
    const bookingInput = holdId ? { ...input, slotHoldId: holdId } : input;
    let booking: Booking;
    if (role === "admin" && selectedStoreCode !== accountStoreCode) {
      booking = await createPublicBooking(selectedStoreCode, bookingInput);
    } else {
      if (isAuthenticated && !user?.email) {
        throw new Error("No pudimos identificar tu cuenta para guardar el turno.");
      }
      if (isAuthenticated ? !isCloudReady() : !isCloudInitialized()) {
        await bootstrapCloudData(
          isAuthenticated ? user!.email! : "guest",
          isAuthenticated ? auth.getIdToken : async () => undefined,
          selectedStoreCode,
        );
      }
      booking = await bookingStore.add(bookingInput);
    }
    slotHoldRef.current = null;
    window.sessionStorage.removeItem(RESERVATION_SLOT_HOLD_SESSION_KEY);
    return booking;
  }

  const selectedProfessional = reservationProfessionals.find(
    (professional) => professional.id === barberId,
  );
  const selectedServices = selectedProfessional?.services ?? [];
  const selectedServiceIds = serviceIds.filter((id) =>
    selectedServices.some((service) => service.id === id),
  );
  const isFullDayBooking = selectedServices.some(
    (service) => selectedServiceIds.includes(service.id) && service.isFullDay,
  );
  const hasSelectedRanges = selectedServices.some(
    (service) =>
      selectedServiceIds.includes(service.id) &&
      (service.usesRanges ??
        Boolean(
          service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length,
        )),
  );
  const isRangeBooking = selectedServices.some(
    (service) =>
      selectedServiceIds.includes(service.id) &&
      (service.isFullDay ||
        (service.usesRanges ??
          Boolean(
            service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length,
          ))),
  );
  const rangeServiceId = selectedServices.find(
    (service) =>
      selectedServiceIds.includes(service.id) &&
      (service.isFullDay ||
        (service.usesRanges ??
          Boolean(
            service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length,
          ))),
  )?.id;
  const duration =
    isRangeBooking && date && selectedProfessional
      ? getServiceDurationForDate(selectedProfessional, date, selectedServiceIds, time)
      : isRangeBooking
        ? 0
        : selectedServices.reduce(
            (total, service) =>
              total + (selectedServiceIds.includes(service.id) ? service.duration : 0),
            0,
          );
  const serviceRanges = useMemo(
    () =>
      isRangeBooking && date && selectedProfessional && rangeServiceId
        ? getServiceRangesForDate(selectedProfessional, date, rangeServiceId)
        : undefined,
    [date, isRangeBooking, rangeServiceId, selectedProfessional],
  );
  const selectedServicePrices = selectedServices
    .filter((service) => selectedServiceIds.includes(service.id))
    .map((service) => service.price);
  const pricingCoupons = (storeSettings?.discountCoupons ?? []).filter(
    (coupon) =>
      !verifiedCoupon ||
      couponStoreCode !== selectedStoreCode ||
      normalizeCouponCode(coupon.code) !== normalizeCouponCode(verifiedCoupon.code),
  );
  if (verifiedCoupon && couponStoreCode === selectedStoreCode) pricingCoupons.push(verifiedCoupon);
  const appliedCoupon =
    couponStoreCode === selectedStoreCode && verifiedCoupon?.code === appliedCouponCode
      ? verifiedCoupon
      : couponForCode(pricingCoupons, appliedCouponCode);
  const pricing = calculateBookingPrice(
    selectedServicePrices,
    customer.paymentMethod,
    storeSettings?.paymentPriceAdjustments,
    pricingCoupons,
    appliedCoupon?.code ?? "",
  );
  const price = pricing.totalPrice;
  const bookingPricingFields = {
    basePrice: pricing.basePrice,
    couponCode: pricing.coupon?.code ?? "",
    couponDiscountAmount: pricing.couponDiscountAmount,
    paymentAdjustmentAmount: pricing.paymentAdjustmentAmount,
    paymentAdjustmentMode: pricing.paymentAdjustmentMode,
    paymentAdjustmentPercent: pricing.paymentAdjustmentPercent,
  };

  async function applyCouponCode(code = couponInput) {
    const normalizedCode = normalizeCouponCode(code);
    if (!normalizedCode) {
      setCouponError("Ingresá un código de cupón.");
      return;
    }
    if (!selectedStoreCode) {
      setCouponError("Seleccioná la sucursal donde querés usar el cupón.");
      return;
    }
    setValidatingCoupon(true);
    setCouponError("");
    try {
      const result = await validateStoreCoupon(normalizedCode, selectedStoreCode);
      if (result.storeCode !== selectedStoreCode) {
        setAppliedCouponCode("");
        setVerifiedCoupon(null);
        setCouponError("La sucursal cambió. Volvé a validar el cupón.");
        return;
      }
      setServerActiveCoupons(result.activeCoupons);
      if (!result.valid || !result.coupon) {
        setAppliedCouponCode("");
        setVerifiedCoupon(null);
        const validCodes = result.activeCoupons.map((coupon) => coupon.code).join(", ");
        setCouponError(
          validCodes
            ? `El código ${normalizedCode} no está activo en ${selectedStore?.name ?? selectedStoreCode}. Cupones de esta sucursal: ${validCodes}.`
            : `${selectedStore?.name ?? selectedStoreCode} no tiene cupones activos configurados.`,
        );
        return;
      }
      setVerifiedCoupon(result.coupon);
      setCouponStoreCode(result.storeCode);
      setAppliedCouponCode(result.coupon.code);
      setCouponInput(result.coupon.code);
      setCouponError("");
    } catch (error) {
      setAppliedCouponCode("");
      setVerifiedCoupon(null);
      setCouponError(
        error instanceof Error ? error.message : "No se pudo validar el cupón para esta sucursal.",
      );
    } finally {
      setValidatingCoupon(false);
    }
  }
  const selectedSlotTimestamp = date && time ? getReservationSlotTimestamp(date, time) : NaN;
  const selectedSlotIsPast =
    Number.isFinite(selectedSlotTimestamp) && selectedSlotTimestamp <= currentTime;
  const reservationDataLoading =
    Boolean(selectedStoreCode) && (!storeSelectionHydrated || storeLoading);

  const releaseCurrentSlotHold = useCallback(async () => {
    const hold = slotHoldRef.current ?? readReservationSlotHold();
    if (!hold) return;
    slotHoldRef.current = null;
    clearStoredReservationSlotHold();
    setReservationSlotHolds((current) => current.filter((entry) => entry.holdId !== hold.holdId));
    try {
      await releaseBookingSlot(hold.storeCode, hold.holdId);
    } catch (error) {
      console.error("No se pudo liberar el horario reservado temporalmente", error);
      toast.error(
        "No pudimos liberar el horario anterior. Se liberará automáticamente en unos minutos.",
      );
    }
  }, []);

  useEffect(() => {
    const loggedOut = wasAuthenticated.current && !isAuthenticated;
    wasAuthenticated.current = isAuthenticated;
    if (!loggedOut) return;
    setTime("");
    void releaseCurrentSlotHold();
  }, [isAuthenticated, releaseCurrentSlotHold]);

  useEffect(() => {
    if (!reservationDraftHydrated || !storeSelectionHydrated || slotClaimInFlight.current) return;
    const hold = slotHoldRef.current ?? readReservationSlotHold();
    if (!hold) return;
    const selectedDate = date ? format(date, "yyyy-MM-dd") : "";
    const selectionMatchesHold =
      (step === 3 || step === 4) &&
      hold.storeCode === selectedStoreCode &&
      hold.barberId === barberId &&
      hold.date === selectedDate &&
      hold.time === time &&
      hold.duration === duration;
    if (!selectionMatchesHold) void releaseCurrentSlotHold();
  }, [
    barberId,
    date,
    duration,
    reservationDraftHydrated,
    releaseCurrentSlotHold,
    selectedStoreCode,
    step,
    storeSelectionHydrated,
    time,
  ]);

  async function claimSelectedSlot(slot = time) {
    const selectedDuration =
      isRangeBooking && date && selectedProfessional
        ? getServiceDurationForDate(selectedProfessional, date, selectedServiceIds, slot)
        : duration;
    if (!date || !selectedProfessional || !selectedStoreCode || !slot || selectedDuration <= 0) {
      throw new Error("Volvé a elegir la fecha y el horario antes de confirmar.");
    }
    if (slotClaimInFlight.current) return;
    slotClaimInFlight.current = true;
    setClaimingSlot(true);
    setClaimingSlotTime(slot);
    const previousHold = slotHoldRef.current ?? readReservationSlotHold();
    const holdId = previousHold?.holdId ?? crypto.randomUUID();
    const dateKey = format(date, "yyyy-MM-dd");
    const slotKey = reservationSlotKey(
      selectedStoreCode,
      barberId,
      dateKey,
      selectedDuration,
      slot,
    );
    try {
      await claimBookingSlot(
        selectedStoreCode,
        {
          barberId,
          serviceIds: selectedServiceIds,
          date: dateKey,
          time: slot,
          duration: selectedDuration,
        },
        holdId,
      );
      slotHoldRef.current = {
        holdId,
        storeCode: selectedStoreCode,
        barberId,
        date: dateKey,
        time: slot,
        duration: selectedDuration,
      };
      saveReservationSlotHold(holdId, selectedStoreCode, barberId, dateKey, slot, selectedDuration);
      setBlockedSlotKeys((current) => {
        const next = new Set(current);
        next.delete(slotKey);
        return next;
      });
      setTime(slot);
      setStepError(null);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo reservar temporalmente el horario.";
      const isConflict =
        message.toLowerCase().includes("reservado") ||
        message.toLowerCase().includes("disponible") ||
        message.toLowerCase().includes("coincide") ||
        message.toLowerCase().includes("pasó");
      if (isConflict) {
        setBlockedSlotKeys((current) => new Set(current).add(slotKey));
        window.setTimeout(() => {
          setBlockedSlotKeys((current) => {
            if (!current.has(slotKey)) return current;
            const next = new Set(current);
            next.delete(slotKey);
            return next;
          });
        }, BOOKING_SLOT_HOLD_DURATION_MS);
      }
      slotHoldRef.current = null;
      clearStoredReservationSlotHold();
      setTime("");
      setStepError(message);
      try {
        await releaseBookingSlot(previousHold?.storeCode ?? selectedStoreCode, holdId);
      } catch (releaseError) {
        console.error("No se pudo limpiar una reserva temporal fallida", releaseError);
      }
      throw error;
    } finally {
      slotClaimInFlight.current = false;
      setClaimingSlot(false);
      setClaimingSlotTime(null);
    }
  }

  async function handleSlotSelect(slot: string) {
    if (slot === time) {
      await releaseCurrentSlotHold();
      setTime("");
      setStepError(null);
      return;
    }
    try {
      await claimSelectedSlot(slot);
    } catch (error) {
      await handleBookingSaveError(error, "No se pudo reservar el horario.");
    }
  }

  useEffect(() => {
    if (!date || !time || !selectedProfessional || duration <= 0) return;
    const availableSlots = getAvailableSlotCapacities(
      selectedProfessional,
      date,
      duration,
      reservationBookings,
      "",
      selectedStoreCode,
      serviceRanges,
    );
    if (availableSlots.some((slot) => slot.time === time)) return;

    setTime("");
    setStepError("Ese horario ya no está disponible. Actualizamos la disponibilidad; elegí otro.");
    if (step === 4) {
      setStep(3);
      navigate({
        to: reservationStepPath(
          3,
          slugifyStoreName(selectedStore?.name ?? "") || routeStoreSlug,
          selectedStore?.code ?? routeStoreCode,
        ) as never,
      });
    }
  }, [
    date,
    duration,
    navigate,
    reservationBookings,
    routeStoreCode,
    routeStoreSlug,
    selectedProfessional,
    selectedStore?.code,
    selectedStore?.name,
    selectedStoreCode,
    isRangeBooking,
    serviceRanges,
    step,
    time,
  ]);

  async function handleBookingSaveError(error: unknown, fallback: string) {
    const message = error instanceof Error ? error.message : fallback;
    const normalizedMessage = message.toLowerCase();
    const isAvailabilityConflict = [
      "acaba de ser reservado",
      "completó sus lugares",
      "reservado temporalmente",
      "no está disponible",
      "horario ya pasó",
    ].some((phrase) => normalizedMessage.includes(phrase));
    if (!isAvailabilityConflict) {
      toast.error(message);
      return;
    }

    try {
      const { data, stores: loadedStores } = await loadReservationStore(
        selectedStoreCode,
        isAuthenticated ? auth.getIdToken : undefined,
        true,
      );
      setReservationProfessionals(data.professionals);
      setReservationBookings(data.bookings);
      setStores(loadedStores);
    } catch {
      // The next availability refresh will reconcile the list if this immediate retry fails.
    }
    await releaseCurrentSlotHold();
    setTime("");
    setStep(3);
    setStepError("Ese horario ya fue reservado. Actualizamos la disponibilidad; elegí otro.");
    navigate({
      to: reservationStepPath(
        3,
        slugifyStoreName(selectedStore?.name ?? "") || routeStoreSlug,
        selectedStore?.code ?? routeStoreCode,
      ) as never,
    });
    toast.error("Ese horario ya fue reservado. Elegí otro horario disponible.");
  }

  function selectProfessional(nextBarberId: string) {
    if (nextBarberId === barberId) return;
    setBarberId(nextBarberId);
    setServiceIds([]);
    setDate(null);
    setTime("");
    setStepError(null);
  }

  function selectServices(nextServiceIds: string[]) {
    setServiceIds(nextServiceIds);
    setDate(null);
    setTime("");
    setStepError(null);
  }

  function createBookingWhatsAppMessage(includePaymentProofNote: boolean) {
    const serviceNames = selectedServices
      .filter((service) => selectedServiceIds.includes(service.id))
      .map((service) => service.name)
      .join(", ");
    const message = `Hola! Quiero confirmar un turno.
Sucursal: ${selectedStore?.name ?? ""}
Dirección: ${selectedStore?.settings.address || "No especificada"}
Cliente: ${customer.fullName}
Teléfono: ${customer.phone}
Email: ${customer.email}
Profesional: ${selectedProfessional?.name ?? ""}
Servicios: ${serviceNames}
Fecha: ${date ? format(date, "EEEE d 'de' MMMM yyyy", { locale: es }) : ""}
Horario: ${time}
Método de pago: ${paymentMethodLabel(customer.paymentMethod)}
Precio total: $${price}
Observaciones: ${customer.notes || "Ninguna"}`;

    return includePaymentProofNote
      ? `${message}\nVoy a enviar el comprobante para que confirme pago.`
      : message;
  }

  useEffect(() => {
    const pathStep = stepForPath(location.pathname);
    if (pathStep === undefined) return;
    setStep(Number(pathStep));
  }, [location.pathname]);

  useEffect(() => {
    if (!reservationResult || step === 4) return;
    setStep(4);
    void navigate({
      to: reservationStepPath(
        4,
        slugifyStoreName(selectedStore?.name ?? "") || routeStoreSlug,
        selectedStore?.code ?? routeStoreCode,
      ) as never,
      replace: true,
    });
  }, [
    navigate,
    reservationResult,
    routeStoreCode,
    routeStoreSlug,
    selectedStore?.code,
    selectedStore?.name,
    step,
  ]);

  function goToStep(nextStep: number) {
    const safeStep = Math.max(0, Math.min(STEPS.length - 1, nextStep));
    setStep(safeStep);
    setStepError(null);
    navigate({
      to: reservationStepPath(
        safeStep,
        slugifyStoreName(selectedStore?.name ?? "") || routeStoreSlug,
        selectedStore?.code ?? routeStoreCode,
      ) as never,
    });
  }

  function goBack() {
    if (step > 0) {
      goToStep(step - 1);
      return;
    }

    const storeSlug = slugifyStoreName(selectedStore?.name ?? "") || routeStoreSlug;
    const storeCode = selectedStore?.code ?? routeStoreCode;
    const storeInfoPath =
      storeSlug && storeCode
        ? `/${encodeURIComponent(storeSlug)}/${encodeURIComponent(storeCode)}`
        : "/";
    void navigate({ to: storeInfoPath as never });
  }

  const canNext = useMemo(() => {
    if (step === 0) {
      return (
        customer.fullName.trim().length > 0 &&
        customer.phone.trim().length >= 6 &&
        /.+@.+\..+/.test(customer.email) &&
        !!customer.paymentMethod
      );
    }
    if (step === 1) return !!barberId;
    if (step === 2)
      return selectedServiceIds.length > 0 && selectedServiceIds.length === serviceIds.length;
    if (step === 3) return !!date && !!time && !selectedSlotIsPast && !claimingSlot;
    return true;
  }, [
    step,
    customer,
    barberId,
    serviceIds,
    selectedServiceIds,
    date,
    time,
    selectedSlotIsPast,
    claimingSlot,
  ]);

  async function confirm() {
    if (confirmingBooking) return;
    if (slotClaimInFlight.current) {
      toast.error("Esperá a que terminemos de reservar el horario.");
      return;
    }
    if (
      isAuthenticated &&
      role === "client" &&
      user?.email &&
      customer.email.trim().toLowerCase() !== user.email.trim().toLowerCase()
    ) {
      toast.error(
        "Para ver este turno en tu cuenta, usá el mismo correo con el que iniciaste sesión.",
      );
      return;
    }
    if (!date || !time) {
      toast.error("Seleccioná fecha y horario antes de confirmar.");
      return;
    }
    if (getReservationSlotTimestamp(date, time) <= Date.now()) {
      toast.error("Ese horario ya pasó y está fuera de horario. Volvé a elegir otro.");
      return;
    }
    if (
      !selectedProfessional ||
      selectedServiceIds.length === 0 ||
      selectedServiceIds.length !== serviceIds.length
    ) {
      toast.error("Volvé a elegir los servicios del profesional seleccionado.");
      return;
    }

    setConfirmingBooking(true);
    try {
      try {
        await claimSelectedSlot();
      } catch (error) {
        await handleBookingSaveError(error, "No se pudo reservar el horario.");
        return;
      }
      if (customer.paymentMethod === "transferencia") {
        try {
          await saveBooking({
            storeCode: selectedStoreCode,
            customer,
            barberId,
            serviceIds: selectedServiceIds,
            date: format(date, "yyyy-MM-dd"),
            time,
            duration,
            totalPrice: price,
            ...bookingPricingFields,
            status: "confirmed",
            paymentStatus: "pending",
          });
          showReservationResult({
            kind: "payment-pending",
            date: format(date, "yyyy-MM-dd"),
            time,
            totalPrice: price,
            paymentMethod: "transferencia",
          });
          window.sessionStorage.removeItem(RESERVATION_DRAFT_SESSION_KEY);
        } catch (error) {
          await handleBookingSaveError(error, "No se pudo guardar el turno.");
        }
        return;
      }

      if (customer.paymentMethod === "tarjeta o mercado pago") {
        setPaymentError(null);
        let pendingBooking: Booking | null = null;
        try {
          pendingBooking = await saveBooking({
            storeCode: selectedStoreCode,
            customer,
            barberId,
            serviceIds: selectedServiceIds,
            date: format(date, "yyyy-MM-dd"),
            time,
            duration,
            totalPrice: price,
            ...bookingPricingFields,
            status: "confirmed",
            paymentStatus: "pending",
          });
          window.localStorage.setItem(
            PENDING_PAYMENT_SESSION_KEY,
            JSON.stringify({
              bookingId: pendingBooking.id,
              cancellationToken: pendingBooking.cancellationToken,
              storeCode: selectedStoreCode,
              date: format(date, "yyyy-MM-dd"),
              time,
              paymentMethod: customer.paymentMethod,
              whatsappMessage: createBookingWhatsAppMessage(true),
            }),
          );
          showReservationResult({
            kind: "payment-pending",
            date: format(date, "yyyy-MM-dd"),
            time,
            paymentMethod: customer.paymentMethod,
          });
          window.sessionStorage.removeItem(RESERVATION_DRAFT_SESSION_KEY);
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.toLowerCase().includes("acaba de ser reservado")
          ) {
            setPaymentError(null);
            await handleBookingSaveError(error, "No se pudo preparar el pago.");
            return;
          }
          setReservationResult(null);
          if (pendingBooking) {
            showReservationResult({
              kind: "payment-pending",
              date: pendingBooking.date,
              time: pendingBooking.time,
              totalPrice: pendingBooking.totalPrice,
              paymentMethod: pendingBooking.customer.paymentMethod,
            });
          }
          setPaymentError(error instanceof Error ? error.message : "No se pudo preparar el pago.");
        }
        return;
      }

      try {
        await saveBooking({
          storeCode: selectedStoreCode,
          customer,
          barberId,
          serviceIds: selectedServiceIds,
          date: format(date, "yyyy-MM-dd"),
          time,
          duration,
          totalPrice: price,
          ...bookingPricingFields,
          status: "confirmed",
        });
        showReservationResult({ kind: "confirmed", date: format(date, "yyyy-MM-dd"), time });
        window.sessionStorage.removeItem(RESERVATION_DRAFT_SESSION_KEY);
        toast.success("¡Turno confirmado!");
      } catch (error) {
        await handleBookingSaveError(error, "No se pudo guardar el turno.");
      }
    } finally {
      setConfirmingBooking(false);
    }
  }

  async function startMercadoPagoPayment() {
    if (startingPayment) return;
    const paymentTab = window.open("about:blank", "_blank");
    if (!paymentTab) {
      toast.error("Permití las ventanas emergentes para abrir el pago en otra pestaña.");
      return;
    }
    paymentTab.opener = null;
    setStartingPayment(true);
    try {
      const saved = window.localStorage.getItem(PENDING_PAYMENT_SESSION_KEY);
      const pendingPayment = saved
        ? (JSON.parse(saved) as { bookingId?: string; cancellationToken?: string })
        : null;
      if (!pendingPayment?.bookingId)
        throw new Error("No encontramos el turno pendiente para iniciar el pago.");

      const response = await fetch("/api/mercadopago/preference", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: pendingPayment.bookingId,
          cancellationToken: pendingPayment.cancellationToken,
        }),
      });
      const result = (await response.json()) as { initPoint?: string; error?: string };
      if (!response.ok || !result.initPoint)
        throw new Error(result.error || "No se pudo preparar el pago.");
      paymentTab.location.href = result.initPoint;
    } catch (error) {
      paymentTab.close();
      toast.error(error instanceof Error ? error.message : "No se pudo iniciar el pago.");
    } finally {
      setStartingPayment(false);
    }
  }

  function sendPendingBookingWhatsApp() {
    if (!storeSettings?.whatsapp) {
      toast.error("La sucursal todavía no configuró su WhatsApp.");
      return;
    }
    let message = createBookingWhatsAppMessage(true);
    try {
      const saved = window.localStorage.getItem(PENDING_PAYMENT_SESSION_KEY);
      const pendingPayment = saved ? (JSON.parse(saved) as { whatsappMessage?: string }) : null;
      if (pendingPayment?.whatsappMessage) message = pendingPayment.whatsappMessage;
    } catch {
      // Uses the current form data if no saved message is available.
    }
    const whatsappUrl = `https://wa.me/${normalizeWhatsappNumber(storeSettings.whatsapp)}?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
  }

  function openTransferPaymentDetails(result: ReservationResult) {
    setPendingTransferReturn({
      date: result.date,
      time: result.time,
      totalPrice: result.totalPrice,
    });
    setReservationResult(null);
    setPaymentDialog("transfer");
  }

  function closeTransferPaymentDetails() {
    setPaymentDialog(null);
    if (pendingTransferReturn) {
      showReservationResult({
        kind: "payment-pending",
        ...pendingTransferReturn,
        paymentMethod: "transferencia",
      });
      setPendingTransferReturn(null);
    }
  }

  async function copyTransferValue(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Dato copiado.");
    } catch {
      toast.error("No se pudo copiar el dato.");
    }
  }

  function handleContinue() {
    if (!selectedStoreCode || !selectedStore) {
      const message = "Elegí una sucursal para poder continuar con la reserva.";
      setStepError(message);
      if (step === 0) {
        setStorePickerOpen(true);
      } else {
        setStep(0);
        void navigate({
          to: reservationStepPath(0, routeStoreSlug, routeStoreCode) as never,
          replace: true,
        });
      }
      toast.error(message);
      return;
    }

    if (!canNext) {
      let message = "Completá los datos antes de continuar.";

      if (step === 0) {
        if (!customer.fullName.trim()) {
          message = "Ingresá tu nombre completo.";
        } else if (customer.phone.trim().length < 6) {
          message = "El teléfono debe tener al menos 6 caracteres.";
        } else if (!/.+@.+\..+/.test(customer.email)) {
          message = "El correo electrónico no es válido.";
        } else if (!customer.paymentMethod) {
          message = "Elegí un método de pago.";
        }
      } else if (step === 1) {
        message = "Elegí un profesional para continuar.";
      } else if (step === 2) {
        message = "Seleccioná al menos un servicio para continuar.";
      } else if (step === 3) {
        message = selectedSlotIsPast
          ? "Ese horario ya pasó y está fuera de horario. Elegí otro horario."
          : "Elegí fecha y horario para continuar.";
      }

      setStepError(message);
      toast.error(message);
      return;
    }

    goToStep(step + 1);
  }

  function startNewBooking() {
    setReservationResult(null);
    setPaymentDialog(null);
    setPaymentError(null);
    window.sessionStorage.removeItem(RESERVATION_DRAFT_SESSION_KEY);
    window.localStorage.removeItem(PENDING_PAYMENT_SESSION_KEY);
    setCustomer(EMPTY_CUSTOMER);
    setClientProfileLoaded(role !== "client");
    setProfileReloadKey((key) => key + 1);
    setBarberId("");
    setServiceIds([]);
    setDate(null);
    setTime("");
    setCouponInput("");
    setAppliedCouponCode("");
    setCouponError("");
    setVerifiedCoupon(null);
    setCouponStoreCode("");
    setServerActiveCoupons(null);
    goToStep(0);
  }

  if (cloudDataReady && (inactiveStore || routeStoreUnavailable)) {
    return (
      <div className="min-h-screen bg-gradient-dark">
        <SiteHeader />
        <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
          <section className="mx-auto w-full max-w-2xl rounded-3xl border border-gold/30 bg-card p-6 text-center sm:p-8">
            <h1 className="font-display text-2xl font-semibold">La sucursal no está habilitada</h1>
            <p className="mt-3 text-muted-foreground">
              Para volver a recibir reservas, el responsable debe renovar el plan de la sucursal.
            </p>
            <Button asChild className="mt-6 bg-gold text-primary-foreground hover:bg-gold-soft">
              <Link to="/plan">Renovar plan</Link>
            </Button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-dark">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
        {step === 0 && !routeStoreSlug && (
          <section
            className={cn(
              "mb-4 w-full rounded-3xl border border-gold/30 bg-card p-6",
              (!selectedStoreCode || !selectedStore) &&
                "cursor-pointer transition-colors hover:bg-gold/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold",
            )}
            role={!selectedStoreCode || !selectedStore ? "button" : undefined}
            tabIndex={!selectedStoreCode || !selectedStore ? 0 : undefined}
            aria-label={
              !selectedStoreCode || !selectedStore ? "Buscar sucursal para reservar" : undefined
            }
            onClick={() => {
              if (!selectedStoreCode || !selectedStore) setStorePickerOpen(true);
            }}
            onKeyDown={(event) => {
              if (
                (!selectedStoreCode || !selectedStore) &&
                (event.key === "Enter" || event.key === " ")
              ) {
                event.preventDefault();
                setStorePickerOpen(true);
              }
            }}
          >
            {selectedStore?.settings.coverImage && (
              <img
                src={selectedStore.settings.coverImage}
                alt={`Portada de ${selectedStore.name}`}
                className="mb-5 h-40 w-full rounded-2xl object-cover sm:h-56"
              />
            )}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                {selectedStore?.logo && (
                  <img
                    src={selectedStore.logo}
                    alt={`Logo de ${selectedStore.name}`}
                    className="h-20 w-20 shrink-0 rounded-full border border-gold/30 bg-background object-contain p-1"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="mt-1 font-display text-2xl font-semibold">
                    {selectedStore?.name ?? "Seleccioná una sucursal · Tocá aquí para buscar"}
                  </h2>
                </div>
              </div>
              {selectedStore &&
                (storeSettings?.googleMapsUrl ? (
                  <a
                    href={storeSettings.googleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-10 items-center gap-1 text-sm text-gold underline-offset-4 hover:underline"
                  >
                    Ver ubicación
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null)}
            </div>
            {selectedStore &&
              (storeEmployees.length > 0 ||
                storeSettings?.description ||
                storeSettings?.address ||
                storeSettings?.googleMapsUrl) && (
                <div className="mt-5 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
                  {storeEmployees.length > 0 && (
                    <div>
                      <p className="text-xs uppercase tracking-wider text-muted-foreground">
                        {storeEmployees.length === 1 ? "Atiende" : "Equipo"}
                      </p>
                      <p className="mt-1 font-medium">{storeEmployees.join(" · ")}</p>
                    </div>
                  )}
                  {storeSettings?.description && (
                    <div className="sm:col-span-2">
                      <p className="text-xs uppercase tracking-wider text-muted-foreground">
                        Sobre la sucursal
                      </p>
                      <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">
                        {storeSettings.description}
                      </p>
                    </div>
                  )}
                  {storeSettings?.address && (
                    <div>
                      <p className="text-xs uppercase tracking-wider text-muted-foreground">
                        Ubicación
                      </p>
                      <p className="mt-1 text-sm">{storeSettings.address}</p>
                    </div>
                  )}
                  {storeSettings?.googleMapsUrl && (
                    <div className="flex flex-wrap items-center gap-3">
                      {typeof googleRating === "number" ? (
                        <div aria-label={`Calificación ${googleRating} de 5 en Google Maps`}>
                          <div className="flex items-center gap-1 text-gold">
                            {Array.from({ length: 5 }, (_, index) => (
                              <Star
                                key={index}
                                className={`h-4 w-4 ${index < Math.round(googleRating) ? "fill-current" : ""}`}
                              />
                            ))}
                            <span className="ml-1 font-semibold">{googleRating.toFixed(1)}</span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {storeSettings.googleReviewCount} reseñas en Google
                          </p>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            {selectedStore && (
              <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
                Código de reserva:{" "}
                <span className="font-medium text-gold">{selectedStore.code}</span>
              </p>
            )}
          </section>
        )}
        {step === 0 && (
          <Dialog
            open={storePickerOpen}
            onOpenChange={(open) => {
              setStorePickerOpen(open);
            }}
          >
            <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-lg">
              <DialogHeader>
                <DialogTitle className="font-display text-2xl">Elegí una sucursal</DialogTitle>
                <DialogDescription>Buscá por nombre o código.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="relative">
                  <Input
                    autoFocus
                    value={storeSearch}
                    onChange={(event) => {
                      setStoreSearch(event.target.value);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        if (matchingStores.length === 1) void chooseStore(matchingStores[0]);
                      }
                    }}
                    placeholder="Nombre o código de sucursal"
                    aria-controls="store-search-results"
                    aria-expanded={Boolean(storeSearch.trim() && matchingStores.length)}
                  />
                  {storeSearch.trim() && matchingStores.length > 0 && (
                    <div
                      id="store-search-results"
                      role="listbox"
                      aria-label="Sucursales encontradas"
                      className="mt-1 rounded-xl border border-gold/40 bg-background p-1 shadow-xl"
                    >
                      {matchingStores.map((store) => (
                        <button
                          key={store.code}
                          type="button"
                          role="option"
                          aria-selected={store.code === selectedStoreCode}
                          onClick={() => void chooseStore(store)}
                          className="flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-left transition hover:bg-gold/10 focus-visible:bg-gold/10 focus-visible:outline-none disabled:opacity-60"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            {store.logo && (
                              <img
                                src={store.logo}
                                alt={`Logo de ${store.name}`}
                                className="h-10 w-10 shrink-0 object-contain"
                              />
                            )}
                            <span className="truncate font-medium">{store.name}</span>
                          </span>
                          <span className="shrink-0 text-sm text-muted-foreground">
                            {store.code}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {storeSelectionPending && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="rounded-lg border border-gold/30 bg-gold/10 px-3 py-2 text-sm text-gold"
                  >
                    Agregando sucursal…
                  </p>
                )}
                {selectedStore && !storeSelectionPending && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/30 bg-emerald-400/5 px-3 py-2.5">
                    <p className="min-w-0 text-sm text-emerald-300">
                      Seleccionada: <span className="font-semibold">{selectedStore.name}</span>
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="bg-gold text-primary-foreground hover:bg-gold-soft"
                      onClick={() => {
                        setStorePickerOpen(false);
                        setStoreSearch("");
                      }}
                    >
                      Continuar
                    </Button>
                  </div>
                )}
                {storeSearch.trim() && matchingStores.length === 0 && (
                  <p
                    role="status"
                    className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
                  >
                    No encontramos sucursales activas con ese nombre o código.
                  </p>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}
        <Stepper step={step} />

        <div className="mt-4 w-full rounded-2xl border border-gold/30 bg-card p-5 sm:p-6">
          {step === 0 && (
            <StepCustomer
              customer={customer}
              setCustomer={setCustomer}
              mercadoPagoAvailable={Boolean(selectedStore?.mercadoPagoConfigured)}
              phoneLoading={role === "client" && !clientProfileLoaded}
              nameLoading={role === "client" && !customer.fullName && !clientIdentityLoaded}
              emailLoading={role === "client" && !customer.email && !clientIdentityLoaded}
            />
          )}
          {step === 1 && (
            <StepBarber
              professionals={reservationProfessionals}
              value={barberId}
              onChange={selectProfessional}
              loading={reservationDataLoading}
            />
          )}
          {step === 2 && (
            <StepServices
              key={barberId}
              professional={selectedProfessional}
              value={selectedServiceIds}
              onChange={selectServices}
              loading={reservationDataLoading}
              paymentAdjustment={paymentAdjustmentFor(
                customer.paymentMethod,
                storeSettings?.paymentPriceAdjustments,
              )}
            />
          )}
          {step === 3 && (
            <StepDateTime
              professional={selectedProfessional}
              bookings={reservationBookings}
              slotHolds={reservationSlotHolds}
              slotHoldsReady={
                slotHoldsLoadedKey === slotHoldsQueryKey && Boolean(slotHoldsQueryKey)
              }
              slotHoldsError={slotHoldsError}
              ownHoldId={slotHoldRef.current?.holdId ?? readReservationSlotHold()?.holdId ?? ""}
              storeCode={selectedStoreCode}
              date={date}
              time={time}
              setTime={setTime}
              onSelectDate={(nextDate) => {
                setDate(nextDate);
                setTime("");
                setStepError(null);
              }}
              onSelectTime={handleSlotSelect}
              blockedSlots={blockedSlotKeys}
              claimingSlot={claimingSlot}
              claimingSlotTime={claimingSlotTime}
              barberId={barberId}
              duration={duration}
              isFullDayBooking={isFullDayBooking}
              isRangeBooking={isRangeBooking}
              hasSelectedRanges={hasSelectedRanges}
              rangeServiceId={rangeServiceId}
              currentTime={currentTime}
            />
          )}
          {step === 4 &&
            (date ? (
              <StepConfirm
                professional={selectedProfessional}
                storeName={selectedStore?.name ?? selectedStoreCode}
                storeCode={selectedStoreCode}
                storeLogo={selectedStore?.logo}
                storeAddress={storeSettings?.address ?? ""}
                cancellationPolicy={storeSettings}
                customer={customer}
                isAuthenticated={isAuthenticated}
                serviceIds={selectedServiceIds}
                date={date}
                time={time}
                duration={duration}
                price={price}
                basePrice={pricing.basePrice}
                adjustedSubtotal={pricing.adjustedSubtotal}
                couponDiscountAmount={pricing.couponDiscountAmount}
                paymentAdjustmentAmount={pricing.paymentAdjustmentAmount}
                paymentAdjustmentMode={pricing.paymentAdjustmentMode}
                paymentAdjustmentPercent={pricing.paymentAdjustmentPercent}
                appliedCouponCode={pricing.coupon?.code ?? ""}
                couponInput={couponInput}
                couponError={couponError}
                onCouponInputChange={(value) => {
                  setCouponInput(value.toLocaleUpperCase("es-AR"));
                  setAppliedCouponCode("");
                  setVerifiedCoupon(null);
                  setCouponStoreCode("");
                  setCouponError("");
                }}
                onApplyCoupon={applyCouponCode}
                validatingCoupon={validatingCoupon}
                onRemoveCoupon={() => {
                  setAppliedCouponCode("");
                  setVerifiedCoupon(null);
                  setCouponStoreCode("");
                  setCouponInput("");
                  setCouponError("");
                }}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Seleccioná fecha y horario para ver el resumen.
              </p>
            ))}
        </div>

        {stepError && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {stepError}
          </div>
        )}
        {step === 4 && selectedSlotIsPast && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
          >
            El horario {time} ya pasó y está fuera de horario. Volvé al paso de horarios y elegí
            otro.
          </div>
        )}
        {paymentError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
          >
            {paymentError}
          </div>
        )}
        <div className="mt-3 flex items-center justify-between gap-3">
          <Button type="button" variant="ghost" onClick={goBack}>
            <ChevronLeft className="mr-1 h-4 w-4" /> Atrás
          </Button>
          {step < STEPS.length - 1 ? (
            <Button
              type="button"
              onClick={handleContinue}
              disabled={reservationDataLoading && (step === 1 || step === 2)}
              className="bg-gold text-primary-foreground hover:bg-gold-soft"
            >
              Continuar <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="button"
              disabled={confirmingBooking || storeLoading || !cloudDataReady || selectedSlotIsPast}
              onClick={() => void confirm()}
              className="h-12 bg-gold px-8 text-base font-semibold text-primary-foreground shadow-gold hover:bg-gold-soft"
            >
              {confirmingBooking ? "CONFIRMANDO..." : "CONFIRMAR TURNO"}
            </Button>
          )}
        </div>
      </main>
      <Dialog
        open={paymentDialog === "transfer"}
        onOpenChange={(open) => {
          if (!open) closeTransferPaymentDetails();
        }}
      >
        <DialogContent>
          {paymentDialog === "transfer" && (
            <>
              <DialogHeader>
                <DialogTitle>Turno reservado · Transferencia pendiente</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
                <TransferDetail
                  label="Titular"
                  value={storeSettings?.transferHolder ?? ""}
                  onCopy={copyTransferValue}
                />
                <TransferDetail
                  label="Banco"
                  value={storeSettings?.transferBank ?? ""}
                  onCopy={copyTransferValue}
                />
                <TransferDetail
                  label="CBU"
                  value={storeSettings?.transferCbu ?? ""}
                  onCopy={copyTransferValue}
                  copyable={!!storeSettings?.transferCbu.trim()}
                />
                <TransferDetail
                  label="Alias"
                  value={storeSettings?.transferAlias ?? ""}
                  onCopy={copyTransferValue}
                  copyable={
                    !storeSettings?.transferCbu.trim() && !!storeSettings?.transferAlias.trim()
                  }
                />
                <p className="border-t border-border pt-3 font-semibold text-gold">
                  Total a pagar: ${(pendingTransferReturn?.totalPrice ?? 0).toLocaleString("es-AR")}
                </p>
              </div>
              <DialogFooter>
                <Button
                  onClick={closeTransferPaymentDetails}
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                >
                  Volver a la reserva
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={reservationResult !== null}
        onOpenChange={(open) => {
          if (!open) startNewBooking();
        }}
      >
        <DialogContent
          className={reservationResult?.kind === "payment-pending" ? "sm:max-w-2xl" : undefined}
        >
          <DialogHeader>
            <DialogTitle>
              {reservationResult?.kind === "confirmed"
                ? "¡Turno confirmado!"
                : reservationResult?.kind === "payment-success"
                  ? "¡Turno confirmado y pagado!"
                  : reservationResult?.kind === "payment-pending"
                    ? "Turno reservado · Pago pendiente"
                    : "Turno no confirmado"}
            </DialogTitle>
            <DialogDescription>
              {reservationResult?.kind === "confirmed"
                ? "Tu reserva quedó confirmada."
                : reservationResult?.kind === "payment-success"
                  ? "Mercado Pago confirmó el pago y el turno ya figura como pagado en la agenda de la sucursal."
                  : reservationResult?.kind === "payment-pending"
                    ? reservationResult.paymentMethod === "transferencia"
                      ? "Tu turno ya quedó confirmado. La sucursal actualizará el estado del pago cuando verifique la transferencia bancaria."
                      : "Tu turno ya quedó confirmado y reservado. El pago está pendiente y la agenda se actualizará automáticamente cuando Mercado Pago lo apruebe."
                    : "El pago no se completó y el horario fue liberado. Podés volver a elegir fecha y hora."}
            </DialogDescription>
          </DialogHeader>
          {(reservationResult?.kind === "confirmed" ||
            reservationResult?.kind === "payment-success" ||
            reservationResult?.kind === "payment-pending") && (
            <div className="rounded-xl border border-gold/30 bg-card p-3">
              <div className="flex items-center gap-3">
                {selectedStore?.logo && (
                  <img
                    src={selectedStore.logo}
                    alt={`Logo de ${selectedStore.name}`}
                    className="h-14 w-14 shrink-0 object-contain"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Sucursal</p>
                  <p className="truncate font-semibold">
                    {selectedStore?.name ?? selectedStoreCode}
                  </p>
                  <p className="text-xs text-muted-foreground">Código: {selectedStoreCode}</p>
                </div>
              </div>
              {reservationResult.date && reservationResult.time && (
                <div className="mt-3 border-t border-border/70 pt-3 text-sm">
                  {storeSettings?.address && (
                    <p className="mb-1">
                      <span className="text-muted-foreground">Dirección: </span>
                      {storeSettings.address}
                    </p>
                  )}
                  <p>
                    <span className="text-muted-foreground">Fecha: </span>
                    {format(parseISO(reservationResult.date), "EEEE d 'de' MMMM yyyy", {
                      locale: es,
                    })}
                  </p>
                  <p className="mt-1">
                    <span className="text-muted-foreground">Horario: </span>
                    {reservationResult.time}
                  </p>
                </div>
              )}
            </div>
          )}
          <DialogFooter
            className={
              reservationResult?.kind === "payment-pending"
                ? "flex-wrap gap-2 sm:flex-nowrap sm:flex-row sm:justify-end"
                : reservationResult?.kind === "confirmed" && customer.paymentMethod === "efectivo"
                  ? "sm:justify-end"
                  : undefined
            }
          >
            {reservationResult?.kind === "payment-pending" && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0 whitespace-nowrap px-3 text-sm"
                  onClick={sendPendingBookingWhatsApp}
                >
                  Avisar reserva por WhatsApp
                </Button>
                {reservationResult.paymentMethod === "transferencia" ? (
                  <Button
                    type="button"
                    className="shrink-0 bg-emerald-500 px-4 text-white hover:bg-emerald-600"
                    onClick={() => openTransferPaymentDetails(reservationResult)}
                  >
                    Pagar
                  </Button>
                ) : reservationResult.paymentMethod === "tarjeta o mercado pago" ? (
                  <Button
                    type="button"
                    disabled={startingPayment}
                    onClick={() => void startMercadoPagoPayment()}
                    className="shrink-0 bg-emerald-500 px-4 text-white hover:bg-emerald-600"
                  >
                    {startingPayment ? "Preparando pago..." : "Pagar"}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  onClick={startNewBooking}
                  className="shrink-0 whitespace-nowrap bg-gold px-3 text-sm text-primary-foreground hover:bg-gold-soft"
                >
                  Reservar otro turno
                </Button>
              </>
            )}
            {reservationResult?.kind === "confirmed" && customer.paymentMethod === "efectivo" && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (!storeSettings?.whatsapp) {
                    toast.error("La sucursal todavía no configuró su WhatsApp.");
                    return;
                  }
                  const whatsappUrl = `https://wa.me/${normalizeWhatsappNumber(storeSettings.whatsapp)}?text=${encodeURIComponent(createBookingWhatsAppMessage(false))}`;
                  window.open(whatsappUrl, "_blank", "noopener,noreferrer");
                }}
              >
                Avisar reserva por WhatsApp
              </Button>
            )}
            {reservationResult?.kind !== "payment-pending" && (
              <Button
                onClick={startNewBooking}
                className="bg-gold text-primary-foreground hover:bg-gold-soft"
              >
                {reservationResult?.kind === "payment-failure"
                  ? "Sacar turno nuevamente"
                  : "Reservar otro turno"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TransferDetail({
  label,
  value,
  onCopy,
  copyable = false,
}: {
  label: string;
  value: string;
  onCopy: (value: string) => void;
  copyable?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="break-all font-medium">{value || "No informado"}</p>
      </div>
      {copyable && value.trim() && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`Copiar ${label}`}
          onClick={() => onCopy(value)}
        >
          <Copy className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

function Stepper({ step }: { step: number }) {
  return (
    <div className="w-full rounded-2xl border border-gold/30 bg-card p-3 sm:p-4">
      <div className="mx-auto flex w-fit max-w-full items-center justify-center gap-2 sm:gap-3">
        {STEPS.map((label, i) => {
          const done = i < step;
          const active = i === step;
          return (
            <div key={label} className="flex shrink-0 items-center gap-2">
              <div
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition",
                  done && "border-gold bg-gold text-primary-foreground",
                  active && "border-gold text-gold",
                  !done && !active && "border-border text-muted-foreground",
                )}
              >
                {done ? <Check className="h-4 w-4" /> : i + 1}
              </div>
              <span
                className={cn(
                  "hidden text-xs sm:inline",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {label}
              </span>
              {i < STEPS.length - 1 && (
                <div className={cn("h-px w-4 sm:w-8 md:w-12", done ? "bg-gold" : "bg-border")} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SectionTitle({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="mb-3">
      <div className="mb-1 inline-flex items-center gap-2 text-xs uppercase tracking-widest text-gold">
        <Icon className="h-3 w-3" /> {title}
      </div>
      <h2 className="font-display text-2xl font-semibold">{subtitle}</h2>
    </div>
  );
}

function StepCustomer({
  customer,
  setCustomer,
  mercadoPagoAvailable,
  phoneLoading,
  nameLoading,
  emailLoading,
}: {
  customer: Customer;
  setCustomer: (c: Customer) => void;
  mercadoPagoAvailable: boolean;
  phoneLoading: boolean;
  nameLoading: boolean;
  emailLoading: boolean;
}) {
  return (
    <div>
      <SectionTitle icon={User} title="Paso 1" subtitle="Tus datos" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre completo *">
          <Input
            required
            value={customer.fullName}
            placeholder={nameLoading ? "Cargando nombre completo..." : ""}
            onChange={(e) => setCustomer({ ...customer, fullName: e.target.value })}
          />
        </Field>
        <Field label="Teléfono *">
          <Input
            required
            value={customer.phone}
            onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
            disabled={phoneLoading}
            placeholder={phoneLoading ? "Cargando..." : ""}
          />
        </Field>
        <Field label="Correo electrónico *">
          <Input
            required
            type="email"
            value={customer.email}
            placeholder={emailLoading ? "Cargando correo..." : ""}
            onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
          />
        </Field>
        <Field label="Método de pago *">
          <select
            required
            className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-gold focus:ring-2 focus:ring-gold/20"
            value={customer.paymentMethod ?? ""}
            onChange={(e) =>
              setCustomer({
                ...customer,
                paymentMethod: e.target.value as Customer["paymentMethod"],
              })
            }
          >
            <option value="" disabled>
              Seleccioná un método de pago
            </option>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia Bancaria</option>
            {mercadoPagoAvailable && (
              <option value="tarjeta o mercado pago">Tarjeta o MercadoPago</option>
            )}
          </select>
          {!mercadoPagoAvailable && (
            <p className="mt-1 text-xs text-muted-foreground">
              Tarjeta o Mercado Pago no está disponible en esta sucursal.
            </p>
          )}
        </Field>
        <div className="sm:col-span-2">
          <Field label="Observaciones">
            <Textarea
              rows={2}
              value={customer.notes}
              onChange={(e) => setCustomer({ ...customer, notes: e.target.value })}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function StepBarber({
  professionals,
  value,
  onChange,
  loading,
}: {
  professionals: Professional[];
  value: string;
  onChange: (v: string) => void;
  loading: boolean;
}) {
  return (
    <div>
      <SectionTitle icon={Briefcase} title="Paso 2" subtitle="Elegí tu profesional" />
      {loading ? (
        <div
          role="status"
          className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"
        >
          Cargando profesionales…
        </div>
      ) : professionals.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          No hay profesionales cargados.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {professionals.map((b) => {
            const selected = value === b.id;
            return (
              <button
                type="button"
                key={b.id}
                onClick={() => onChange(b.id)}
                className={cn(
                  "group flex items-center gap-4 rounded-xl border p-4 text-left transition-all",
                  selected
                    ? "border-gold bg-gold/5 shadow-gold"
                    : "border-border bg-card hover:border-gold/40",
                )}
              >
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-gold/30 to-gold/5 font-display text-lg font-semibold text-gold">
                  {b.name
                    .split(" ")
                    .map((word) => word[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-lg font-semibold">{b.name}</div>
                  <div className="text-sm text-muted-foreground">{b.specialty}</div>
                  {b.address && <div className="text-sm text-muted-foreground">{b.address}</div>}
                  <div className="mt-1 text-xs text-muted-foreground">
                    {b.services.length} servicios
                  </div>
                </div>
                {selected && <Check className="h-5 w-5 text-gold" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StepServices({
  value,
  onChange,
  professional,
  loading,
  paymentAdjustment,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  professional?: Professional;
  loading: boolean;
  paymentAdjustment: ReturnType<typeof paymentAdjustmentFor>;
}) {
  const professionalServices = professional?.services ?? [];
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const hasConfiguredRanges = (service: Professional["services"][number]) =>
    service.usesRanges ??
    Boolean(service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length);
  const isRangeService = (service: Professional["services"][number]) =>
    service.isFullDay || hasConfiguredRanges(service);
  const includesRangeService = professionalServices.some(
    (service) => value.includes(service.id) && isRangeService(service),
  );
  const includesRegularService = professionalServices.some(
    (service) => value.includes(service.id) && !isRangeService(service),
  );
  const includesFullDayService = professionalServices.some(
    (service) => value.includes(service.id) && service.isFullDay,
  );
  const includesConfiguredRanges = professionalServices.some(
    (service) => value.includes(service.id) && hasConfiguredRanges(service),
  );
  const selectedRangeServiceId = professionalServices.find(
    (service) => value.includes(service.id) && isRangeService(service),
  )?.id;
  const totalDur = professionalServices.reduce(
    (total, service) =>
      total + (!includesRangeService && value.includes(service.id) ? service.duration : 0),
    0,
  );
  const totalPrice = professionalServices.reduce(
    (total, service) =>
      total +
      (value.includes(service.id) ? adjustedServicePrice(service.price, paymentAdjustment) : 0),
    0,
  );

  return (
    <div>
      <SectionTitle icon={Star} title="Paso 3" subtitle="Servicios" />
      <p className="mb-4 text-sm text-muted-foreground">
        Podés seleccionar varios servicios normales. Los servicios con rangos horarios se reservan
        por separado.
      </p>
      {paymentAdjustment.mode !== "none" && paymentAdjustment.percent > 0 && (
        <p className="mb-4 rounded-lg border border-gold/30 bg-gold/5 px-3 py-2 text-sm text-gold">
          {paymentAdjustment.mode === "discount"
            ? `${paymentAdjustment.percent}% OFF aplicado por pagar con este método.`
            : `Se agrega un ${paymentAdjustment.percent}% por pagar con este método.`}
        </p>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        {loading ? (
          <div
            role="status"
            className="rounded-2xl border border-border bg-muted p-6 text-sm text-muted-foreground"
          >
            Cargando servicios…
          </div>
        ) : professionalServices.length === 0 ? (
          <div className="rounded-2xl border border-border bg-muted p-6 text-sm text-muted-foreground">
            Seleccioná un profesional para ver sus servicios disponibles.
          </div>
        ) : (
          professionalServices.map((s) => {
            const selected = value.includes(s.id);
            const disabled =
              !selected &&
              ((includesRangeService && s.id !== selectedRangeServiceId) ||
                (includesRegularService && isRangeService(s)));
            const displayedPrice = adjustedServicePrice(s.price, paymentAdjustment);
            return (
              <button
                type="button"
                key={s.id}
                onClick={() => toggle(s.id)}
                disabled={disabled}
                className={cn(
                  "flex items-center justify-between rounded-xl border px-4 py-3 text-left transition",
                  selected ? "border-gold bg-gold/5" : "border-border bg-card hover:border-gold/30",
                  disabled && "cursor-not-allowed opacity-50",
                )}
              >
                <div>
                  <div className="font-medium">{s.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {s.isFullDay && <div>Día completo</div>}
                    {hasConfiguredRanges(s) && <div>1 turno por rango</div>}
                    {!s.isFullDay && !hasConfiguredRanges(s) && formatDuration(s.duration)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    {displayedPrice !== s.price && (
                      <span className="mr-2 text-xs text-muted-foreground line-through">
                        ${s.price.toLocaleString("es-AR")}
                      </span>
                    )}
                    <span className="font-display text-base font-semibold text-gold">
                      ${displayedPrice.toLocaleString("es-AR")}
                    </span>
                    {paymentAdjustment.mode === "discount" && paymentAdjustment.percent > 0 && (
                      <span className="ml-2 text-xs text-emerald-400">
                        {paymentAdjustment.percent}% OFF
                      </span>
                    )}
                  </div>
                  <div
                    className={cn(
                      "flex h-5 w-5 items-center justify-center rounded-md border",
                      selected ? "border-gold bg-gold text-primary-foreground" : "border-border",
                    )}
                  >
                    {selected && <Check className="h-3 w-3" />}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {value.length > 0 && (
        <div className="mt-6 flex items-center justify-between rounded-xl border border-gold/30 bg-gold/5 px-5 py-4">
          <div className="text-sm">
            <span className="text-muted-foreground">
              {value.length} servicio{value.length > 1 ? "s" : ""} ·{" "}
            </span>
            <span className="font-medium">
              {includesFullDayService && <span>Día completo</span>}
              {includesFullDayService && includesConfiguredRanges && (
                <span className="mx-1">·</span>
              )}
              {includesConfiguredRanges && <span>1 turno por rango</span>}
              {!includesFullDayService && !includesConfiguredRanges && formatDuration(totalDur)}
            </span>
          </div>
          <div className="font-display text-xl font-semibold text-gold">
            ${totalPrice.toLocaleString("es-AR")}
          </div>
        </div>
      )}
    </div>
  );
}

function StepDateTime({
  date,
  onSelectDate,
  time,
  setTime,
  onSelectTime,
  barberId,
  duration,
  isFullDayBooking,
  isRangeBooking,
  hasSelectedRanges,
  rangeServiceId,
  professional,
  bookings,
  slotHolds,
  slotHoldsReady,
  slotHoldsError,
  ownHoldId,
  storeCode,
  blockedSlots,
  claimingSlot,
  claimingSlotTime,
  currentTime,
}: {
  date: Date | null;
  onSelectDate: (d: Date) => void;
  time: string;
  setTime: (t: string) => void;
  onSelectTime: (t: string) => void;
  barberId: string;
  duration: number;
  isFullDayBooking: boolean;
  isRangeBooking: boolean;
  hasSelectedRanges: boolean;
  rangeServiceId?: string;
  professional?: Professional;
  bookings: Booking[];
  slotHolds: BookingSlotHold[];
  slotHoldsReady: boolean;
  slotHoldsError: string;
  ownHoldId: string;
  storeCode: string;
  blockedSlots: Set<string>;
  claimingSlot: boolean;
  claimingSlotTime: string | null;
  currentTime: number;
}) {
  const today = startOfToday();
  const scheduledDates = professional?.scheduleDates
    ?.map((entry) => ({ ...entry, parsed: parseISO(entry.date) }))
    .filter(
      (entry) => !Number.isNaN(entry.parsed.getTime()) && entry.parsed >= today && !entry.closed,
    )
    .sort((a, b) => a.parsed.getTime() - b.parsed.getTime());
  const hasWeeklySchedule = (professional?.weeklySchedule?.length ?? 0) > 0;
  const hasSpecificSchedule = (professional?.scheduleDates?.length ?? 0) > 0;
  const hasFullDayWindow = (day: Date) =>
    Boolean(
      professional &&
      rangeServiceId &&
      getServiceRangesForDate(professional, day, rangeServiceId).length > 0,
    );
  const days = hasWeeklySchedule
    ? Array.from({ length: 60 }, (_, i) => addDays(today, i)).filter(
        (day) =>
          professional &&
          (isRangeBooking
            ? hasFullDayWindow(day)
            : isProfessionalAvailableOnDate(professional, day)),
      )
    : hasSpecificSchedule
      ? (scheduledDates
          ?.map((entry) => entry.parsed)
          .filter((day) => !isRangeBooking || hasFullDayWindow(day)) ?? [])
      : professional?.availableSlots.length
        ? Array.from({ length: 21 }, (_, i) => addDays(today, i)).filter(
            (day) => !isRangeBooking || hasFullDayWindow(day),
          )
        : [];
  const professionalSlots = professional?.availableSlots ?? [];
  const dateKey = date ? format(date, "yyyy-MM-dd") : "";
  const slotsNeeded = Math.max(1, Math.ceil(duration / 15));
  const scheduleDay = date && professional ? getScheduleForDate(professional, date) : undefined;
  const serviceRanges =
    date && professional && isRangeBooking && rangeServiceId
      ? getServiceRangesForDate(professional, date, rangeServiceId)
      : [];
  function durationForSlot(slot: string) {
    const range = serviceRanges.find((item) => item.start === slot);
    if (!range) return duration;
    const start = Number(range.start.slice(0, 2)) * 60 + Number(range.start.slice(3, 5));
    const end = Number(range.end.slice(0, 2)) * 60 + Number(range.end.slice(3, 5));
    return end - start;
  }
  const slotCapacity = isRangeBooking ? 1 : (scheduleDay?.capacity ?? 1);
  const slots = isRangeBooking
    ? serviceRanges.map((range) => range.start)
    : scheduleDay
      ? scheduleDay.closed
        ? []
        : generateSlotsFromSchedule(scheduleDay)
      : professionalSlots;

  function fitsSelectedDuration(slot: string): boolean {
    if (isRangeBooking) return durationForSlot(slot) > 0;
    const [h, m] = slot.split(":").map(Number);
    const start = h * 60 + m;
    if (scheduleDay) {
      const end = Number(scheduleDay.end.slice(0, 2)) * 60 + Number(scheduleDay.end.slice(3, 5));
      return start + duration <= end;
    }
    for (let i = 0; i < slotsNeeded; i++) {
      const t = start + i * 15;
      const key = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
      if (!slots.includes(key)) return false;
    }
    return true;
  }

  function isSlotPast(slot: string) {
    if (!date) return false;
    return getReservationSlotTimestamp(date, slot) <= currentTime;
  }

  const hasDurationFit = slots.some(fitsSelectedDuration);

  function remainingForSlot(slot: string): number {
    if (!date) return 0;
    const [hours, minutes] = slot.split(":").map(Number);
    const start = hours * 60 + minutes;
    const slotDuration = durationForSlot(slot);
    const end = start + slotDuration;
    const overlappingBookings = bookings.filter((booking) => {
      if (
        booking.date !== dateKey ||
        booking.barberId !== barberId ||
        booking.status === "cancelled"
      )
        return false;
      const [bookingHours, bookingMinutes] = booking.time.split(":").map(Number);
      const bookingStart = bookingHours * 60 + bookingMinutes;
      return start < bookingStart + booking.duration && bookingStart < end;
    });
    const overlappingHolds = slotHolds.filter((hold) => {
      if (
        hold.holdId === ownHoldId ||
        hold.date !== dateKey ||
        hold.barberId !== barberId ||
        hold.expiresAt <= Date.now()
      )
        return false;
      const [holdHours, holdMinutes] = hold.time.split(":").map(Number);
      const holdStart = holdHours * 60 + holdMinutes;
      return start < holdStart + hold.duration && holdStart < end;
    });
    let maximumOverlapping = 0;
    for (let minute = start; minute < end; minute += 15) {
      const overlappingBookingsAtMinute = overlappingBookings.filter((booking) => {
        const [bookingHours, bookingMinutes] = booking.time.split(":").map(Number);
        const bookingStart = bookingHours * 60 + bookingMinutes;
        return minute < bookingStart + booking.duration && bookingStart < minute + 15;
      }).length;
      const overlappingHoldsAtMinute = overlappingHolds.filter((hold) => {
        const [holdHours, holdMinutes] = hold.time.split(":").map(Number);
        const holdStart = holdHours * 60 + holdMinutes;
        return minute < holdStart + hold.duration && holdStart < minute + 15;
      }).length;
      maximumOverlapping = Math.max(
        maximumOverlapping,
        overlappingBookingsAtMinute + overlappingHoldsAtMinute,
      );
    }
    return Math.max(0, slotCapacity - maximumOverlapping);
  }

  function isSlotAvailable(slot: string): boolean {
    return (
      slotHoldsReady &&
      !blockedSlots.has(
        reservationSlotKey(storeCode, barberId, dateKey, durationForSlot(slot), slot),
      ) &&
      !isSlotPast(slot) &&
      fitsSelectedDuration(slot) &&
      remainingForSlot(slot) > 0
    );
  }

  useEffect(() => {
    if (date && time && getReservationSlotTimestamp(date, time) <= currentTime) setTime("");
  }, [currentTime, date, setTime, time]);

  return (
    <div>
      <SectionTitle icon={CalIcon} title="Paso 4" subtitle="Fecha y horario" />

      <Label className="mb-3 block text-xs uppercase tracking-wider text-muted-foreground">
        Fecha
      </Label>
      <div className="gold-scrollbar -mx-1 flex gap-2 overflow-x-auto pb-3">
        {days.map((d) => {
          const scheduleForDay = professional ? getScheduleForDate(professional, d) : undefined;
          const closed = isRangeBooking
            ? !hasFullDayWindow(d)
            : scheduleForDay
              ? scheduleForDay.closed || generateSlotsFromSchedule(scheduleForDay).length === 0
              : (hasSpecificSchedule && !hasWeeklySchedule) || professionalSlots.length === 0;
          const selected = date && isSameDay(d, date);
          const past = isBefore(d, today);
          const disabled = closed || past;
          return (
            <button
              type="button"
              key={d.toISOString()}
              disabled={disabled || claimingSlot}
              onClick={() => onSelectDate(d)}
              className={cn(
                "flex w-16 shrink-0 flex-col items-center rounded-xl border px-2 py-3 transition",
                selected
                  ? "border-gold bg-gold text-primary-foreground"
                  : "border-border bg-card hover:border-gold/40",
                disabled && "cursor-not-allowed opacity-30 hover:border-border",
              )}
            >
              <span className="text-[10px] uppercase tracking-widest">
                {format(d, "EEE", { locale: es })}
              </span>
              <span className="font-display text-2xl font-semibold">{format(d, "d")}</span>
              <span className="text-[10px] uppercase">{format(d, "MMM", { locale: es })}</span>
            </button>
          );
        })}
      </div>

      <Label className="mb-3 mt-6 block text-xs uppercase tracking-wider text-muted-foreground">
        Horario{" "}
        {date && (
          <span className="ml-2 normal-case text-muted-foreground/70">
            {isFullDayBooking && "(Día completo)"}
            {hasSelectedRanges && ` (${serviceRanges.length} rangos · 1 turno por rango)`}
            {!isFullDayBooking && !hasSelectedRanges && ` (${formatDuration(duration)})`}
          </span>
        )}
      </Label>
      {date && slotHoldsReady && slotHoldsError && (
        <p role="status" className="mb-2 text-sm text-muted-foreground">
          {slotHoldsError}
        </p>
      )}
      {!date ? (
        <p className="text-sm text-muted-foreground">Elegí primero una fecha.</p>
      ) : !slotHoldsReady ? (
        slotHoldsError ? (
          <p role="status" className="text-sm text-muted-foreground">
            {slotHoldsError}
          </p>
        ) : (
          <div
            role="status"
            aria-label="Cargando disponibilidad"
            className="flex justify-center py-4"
          >
            <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
          </div>
        )
      ) : slots.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No hay horarios disponibles para esta fecha. Elegí otro día o revisá la disponibilidad del
          profesional.
        </p>
      ) : !hasDurationFit ? (
        <p className="text-sm text-muted-foreground">
          Se sobrepasa el turno: la duración seleccionada ({formatDuration(duration)}) no entra en
          el horario de esta fecha. Elegí un horario anterior o un servicio de menor duración.
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6">
          {slots.map((s) => {
            const durationFits = fitsSelectedDuration(s);
            const slotPast = isSlotPast(s);
            const avail = isSlotAvailable(s);
            const remaining = remainingForSlot(s);
            const selected = claimingSlot ? claimingSlotTime === s : time === s;
            const range = serviceRanges.find((item) => item.start === s);
            return (
              <button
                type="button"
                key={s}
                disabled={claimingSlot || !avail}
                onClick={() => onSelectTime(s)}
                className={cn(
                  "flex flex-col items-center rounded-lg border px-2 py-2 text-sm font-medium transition",
                  selected
                    ? "border-gold bg-gold text-primary-foreground"
                    : "border-border bg-card hover:border-gold/40",
                  !avail && "cursor-not-allowed opacity-25 line-through hover:border-border",
                )}
              >
                <span>
                  {hasSelectedRanges
                    ? range
                      ? `${range.start}–${range.end}`
                      : s
                    : isFullDayBooking
                      ? "Día completo"
                      : s}
                </span>
                <span className="text-[10px] font-normal opacity-75">
                  {slotPast
                    ? "Fuera de horario"
                    : !durationFits
                      ? "Se sobrepasa el turno"
                      : claimingSlotTime === s
                        ? "Reservando..."
                        : blockedSlots.has(
                              reservationSlotKey(
                                storeCode,
                                barberId,
                                dateKey,
                                durationForSlot(s),
                                s,
                              ),
                            )
                          ? "Ocupado"
                          : avail
                            ? hasSelectedRanges
                              ? "1 turno por rango"
                              : isFullDayBooking
                                ? "Día completo"
                                : `${remaining} disponible${remaining === 1 ? "" : "s"}`
                            : "Completo"}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {time && !claimingSlot && (
        <p role="status" className="mt-3 text-xs text-muted-foreground">
          Este horario queda reservado temporalmente por hasta 5 minutos mientras completás la
          confirmación.
        </p>
      )}
    </div>
  );
}

function StepConfirm({
  professional,
  storeName,
  storeCode,
  storeLogo,
  storeAddress,
  cancellationPolicy,
  customer,
  isAuthenticated,
  serviceIds,
  date,
  time,
  duration,
  price,
  basePrice,
  adjustedSubtotal,
  couponDiscountAmount,
  paymentAdjustmentAmount,
  paymentAdjustmentMode,
  paymentAdjustmentPercent,
  appliedCouponCode,
  couponInput,
  couponError,
  validatingCoupon,
  onCouponInputChange,
  onApplyCoupon,
  onRemoveCoupon,
}: {
  professional?: Professional;
  storeName: string;
  storeCode: string;
  storeLogo?: string;
  storeAddress: string;
  cancellationPolicy?: Store["settings"];
  customer: Customer;
  isAuthenticated: boolean;
  serviceIds: string[];
  date: Date;
  time: string;
  duration: number;
  price: number;
  basePrice: number;
  adjustedSubtotal: number;
  couponDiscountAmount: number;
  paymentAdjustmentAmount: number;
  paymentAdjustmentMode: "none" | "discount" | "surcharge";
  paymentAdjustmentPercent: number;
  appliedCouponCode: string;
  couponInput: string;
  couponError: string;
  validatingCoupon: boolean;
  onCouponInputChange: (value: string) => void;
  onApplyCoupon: (code?: string) => void | Promise<void>;
  onRemoveCoupon: () => void;
}) {
  const serviceNames = serviceIds
    .map((id) => professional?.services.find((service) => service.id === id)?.name)
    .filter(Boolean)
    .join(", ");
  const isFullDayReservation = serviceIds.some(
    (id) => professional?.services.find((service) => service.id === id)?.isFullDay,
  );
  const rangeService = serviceIds
    .map((id) => professional?.services.find((service) => service.id === id))
    .find(
      (service) =>
        service &&
        (service.isFullDay ||
          (service.usesRanges ??
            Boolean(
              service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length,
            ))),
    );
  const selectedRange =
    rangeService && professional
      ? getServiceRangesForDate(professional, date, rangeService.id).find(
          (range) => range.start === time,
        )
      : undefined;
  return (
    <div>
      <SectionTitle icon={Check} title="Paso 5" subtitle="Resumen de tu turno" />
      <div
        role="note"
        className="mb-4 rounded-xl border border-red-500/50 bg-red-500/10 p-4 text-sm text-red-200"
      >
        <p className="font-semibold text-red-300">Políticas de cancelación y devolución</p>
        <p className="mt-1">
          {cancellationPolicy?.noRefunds || !cancellationPolicy?.allowRefunds
            ? "Esta sucursal no acepta devoluciones de pagos."
            : `Si se aprueba una devolución, se reintegrará el ${cancellationPolicy?.refundPercent ?? 100}% del importe pagado.`}
        </p>
        {!cancellationPolicy?.noRefunds && cancellationPolicy?.allowRefunds !== false && (
          <p className="mt-1">
            Podés solicitar una devolución hasta{" "}
            {cancellationPolicy?.cancellationWindowMinutes ?? 30} minutos antes del turno. Cancelar
            un turno sin pago confirmado no depende de este plazo.
          </p>
        )}
      </div>
      {!isAuthenticated && (
        <div
          role="note"
          className="mb-4 rounded-xl border border-gold/30 bg-gold/10 p-4 text-sm text-foreground"
        >
          <p className="font-semibold text-gold">¿Querés gestionar tu turno después?</p>
          <p className="mt-1 text-muted-foreground">
            Para cambiar el horario, solicitar una devolución o consultar más detalles, necesitás
            registrarte. Si lo hacés después de reservar, usá este mismo correo electrónico y el
            turno aparecerá automáticamente en tu cuenta; no hace falta volver a reservar.
          </p>
        </div>
      )}
      <div className="grid gap-3 text-sm">
        <div className="flex items-center justify-between gap-4 border-b border-border/60 py-3">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">Sucursal</span>
          <span className="flex min-w-0 items-center gap-2 text-right font-medium">
            {storeLogo && (
              <img
                src={storeLogo}
                alt={`Logo de ${storeName}`}
                className="h-10 w-10 shrink-0 object-contain"
              />
            )}
            <span className="min-w-0">
              {storeName} · {storeCode}
            </span>
          </span>
        </div>
        {storeAddress && <Row label="Dirección" value={storeAddress} />}
        <Row label="Cliente" value={customer.fullName} />
        <Row label="Contacto" value={`${customer.email} · ${customer.phone}`} />
        <Row label="Profesional" value={professional?.name ?? "-"} />
        <Row label="Servicios" value={serviceNames || "-"} />
        <Row label="Fecha" value={format(date, "EEEE d 'de' MMMM, yyyy", { locale: es })} />
        <Row
          label="Horario"
          value={
            selectedRange && !isFullDayReservation
              ? `${selectedRange.start}–${selectedRange.end} (${formatDuration(duration)})`
              : time
          }
        />
        <Row label="Método de pago" value={paymentMethodLabel(customer.paymentMethod)} />
        <Row
          label="Duración"
          value={
            isFullDayReservation
              ? `Día completo (${formatDuration(duration)})`
              : formatDuration(duration)
          }
          icon={Clock}
        />
        {customer.notes && <Row label="Observaciones" value={customer.notes} />}
      </div>
      <div className="mt-5 space-y-3 rounded-xl border border-border bg-background/50 p-4">
        <div>
          <p className="font-medium">¿Tenés un cupón de descuento?</p>
          <p className="mt-1 text-xs text-muted-foreground">
            El descuento se calcula sobre el subtotal después del ajuste por método de pago.
          </p>
        </div>
        {appliedCouponCode ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
            <span className="text-sm text-emerald-300">
              Cupón <strong className="font-mono">{appliedCouponCode}</strong> aplicado
            </span>
            <Button type="button" size="sm" variant="outline" onClick={onRemoveCoupon}>
              Eliminar cupón
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={couponInput}
                onChange={(event) => onCouponInputChange(event.target.value)}
                maxLength={32}
                placeholder="Ingresá tu código"
                aria-label="Código de descuento"
                disabled={validatingCoupon}
              />
              <Button
                type="button"
                variant="outline"
                disabled={validatingCoupon}
                onClick={() => void onApplyCoupon()}
              >
                {validatingCoupon ? "Validando…" : "Aplicar"}
              </Button>
            </div>
          </>
        )}
        {couponError && (
          <p role="alert" className="text-sm text-red-300">
            {couponError}
          </p>
        )}
      </div>
      <div className="mt-5 space-y-2 rounded-xl border border-border bg-background/40 p-4 text-sm">
        <div className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">Subtotal de servicios</span>
          <span>${basePrice.toLocaleString("es-AR")}</span>
        </div>
        {paymentAdjustmentMode !== "none" && paymentAdjustmentPercent > 0 && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">
              {paymentAdjustmentMode === "discount" ? "Descuento" : "Recargo"} por método de pago (
              {paymentAdjustmentPercent}%)
            </span>
            <span
              className={
                paymentAdjustmentMode === "discount" ? "text-emerald-400" : "text-foreground"
              }
            >
              {paymentAdjustmentMode === "discount" ? "−" : "+"}$
              {Math.abs(paymentAdjustmentAmount).toLocaleString("es-AR")}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
          <span className="text-muted-foreground">Subtotal ajustado</span>
          <span>${adjustedSubtotal.toLocaleString("es-AR")}</span>
        </div>
        {couponDiscountAmount > 0 && (
          <div className="flex items-center justify-between gap-3 text-emerald-400">
            <span>Descuento del cupón {appliedCouponCode}</span>
            <span>−${couponDiscountAmount.toLocaleString("es-AR")}</span>
          </div>
        )}
      </div>
      <div className="mt-6 flex items-center justify-between rounded-xl border border-gold/30 bg-gold/5 px-5 py-4">
        <span className="text-sm uppercase tracking-wider text-muted-foreground">Precio total</span>
        <span className="font-display text-3xl font-semibold text-gold">
          ${price.toLocaleString("es-AR")}
        </span>
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Una vez confirmado, el horario quedará reservado.
      </p>
    </div>
  );
}

function Row({ label, value, icon: Icon }: { label: string; value: string; icon?: LucideIcon }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-3 last:border-0">
      <span className="text-xs uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5 text-right font-medium">
        {Icon && <Icon className="h-3.5 w-3.5 text-gold" />}
        {value}
      </span>
    </div>
  );
}
