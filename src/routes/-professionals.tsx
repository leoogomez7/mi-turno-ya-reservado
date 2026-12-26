import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Check, Clock3, Copy, ImagePlus, Plus, QrCode, Trash2, X } from "lucide-react";
import { format, getDay, parseISO, startOfToday } from "date-fns";
import { es } from "date-fns/locale";
import { QRCodeCanvas } from "qrcode.react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import {
  getProfessionalServiceAvailabilityLabel,
  getProfessionalServiceRangesError,
  professionalStore,
  type Professional,
  type ProfessionalService,
  type ProfessionalServiceDateRanges,
  type ProfessionalServiceTimeRange,
  type ProfessionalServiceWeeklyRanges,
} from "@/lib/professional-store";
import { AuthRequired } from "@/components/auth-required";
import { useAppAuth } from "@/lib/auth-context";
import {
  createStore,
  getAvailableStores,
  getCurrentStoreCode,
  getStoreMercadoPagoCredentials,
  isCloudInitialized,
  saveStoreMercadoPagoCredentials,
  updateStoreCancellationPolicy,
  updateStoreReceiptSetting,
  updateStoreContact,
  updateStoreLogo,
  updateStoreProfile,
  updateStorePricingSettings,
  updateStoreSettings,
  type StoreSettings,
  type PaymentPriceAdjustment,
  type PaymentPriceAdjustments,
  type StoreDiscountCoupon,
} from "@/lib/cloud-sync";
import { LoadingScreen } from "@/components/loading-screen";
import { Calendar } from "@/components/ui/calendar";

const defaultFormState: Partial<Professional> = {
  name: "",
  specialty: "",
  address: "",
  availableSlots: [],
  services: [],
  scheduleDates: [],
  weeklySchedule: [],
};

const WEEKDAYS = [
  { id: 1, label: "Lunes" },
  { id: 2, label: "Martes" },
  { id: 3, label: "Miércoles" },
  { id: 4, label: "Jueves" },
  { id: 5, label: "Viernes" },
  { id: 6, label: "Sábado" },
  { id: 0, label: "Domingo" },
];

const emptyStoreSettings: StoreSettings = {
  address: "",
  street: "",
  height: "",
  city: "",
  province: "",
  postalCode: "",
  description: "",
  googleMapsUrl: "",
  googleReviewUrl: "",
  googleRating: null,
  googleReviewCount: 0,
  coverImage: "",
  whatsapp: "",
  instagram: "",
  transferHolder: "",
  transferBank: "",
  transferCbu: "",
  transferAlias: "",
  noRefunds: false,
  allowRefunds: true,
  acceptsReceipts: false,
  refundPercent: 100,
  cancellationWindowMinutes: 30,
  discountCoupons: [],
  paymentPriceAdjustments: {
    efectivo: { mode: "none", percent: 0 },
    transferencia: { mode: "none", percent: 0 },
    "tarjeta o mercado pago": { mode: "none", percent: 0 },
  },
};

function ResponsiveTimePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [currentHour, currentMinute] = value.split(":");
  const hour = /^\d{2}$/.test(currentHour ?? "") ? currentHour : "09";
  const minute = /^\d{2}$/.test(currentMinute ?? "") ? currentMinute : "00";
  const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, "0"));
  const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));

  return (
    <>
      <div className="sm:hidden">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              aria-label={`Elegir horario, ${hour}:${minute}`}
              aria-expanded={open}
              className="h-11 w-full justify-between border-gold/30 bg-background px-3 font-mono text-lg tracking-wider"
            >
              <span className="flex items-center gap-2">
                <Clock3 className="h-4 w-4 text-gold" />
                {hour}:{minute}
              </span>
              <span className="text-xs font-sans tracking-normal text-muted-foreground">
                Elegir
              </span>
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-[min(22rem,calc(100vw-2rem))] rounded-2xl border-gold/30 bg-card p-4 shadow-xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-widest text-muted-foreground">
                  Elegí el horario
                </p>
                <p className="mt-1 font-mono text-4xl font-semibold tracking-widest text-gold">
                  {hour}:{minute}
                </p>
              </div>
              <Clock3 className="h-7 w-7 text-gold/70" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="mb-1 text-center text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Hora
                </p>
                <div className="grid max-h-40 grid-cols-4 gap-1 overflow-y-auto rounded-xl border border-border bg-background/60 p-1">
                  {hours.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={hour === option}
                      onClick={() => onChange(`${option}:${minute}`)}
                      className={`h-9 rounded-lg text-sm transition-colors ${hour === option ? "bg-gold font-semibold text-primary-foreground" : "text-foreground hover:bg-gold/10"}`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1 text-center text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Minutos
                </p>
                <div className="grid max-h-40 grid-cols-3 gap-1 overflow-y-auto rounded-xl border border-border bg-background/60 p-1">
                  {minutes.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={minute === option}
                      onClick={() => onChange(`${hour}:${option}`)}
                      className={`h-9 rounded-lg text-sm transition-colors ${minute === option ? "bg-gold font-semibold text-primary-foreground" : "text-foreground hover:bg-gold/10"}`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <Button
              type="button"
              onClick={() => setOpen(false)}
              className="mt-3 w-full bg-gold text-primary-foreground hover:bg-gold-soft"
            >
              Listo
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      <Input
        type="time"
        className="scheme-dark hidden w-full [&::-webkit-calendar-picker-indicator]:invert sm:block"
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </>
  );
}

async function prepareStoreLogo(file: File, positionX: number, positionY: number, zoom: number) {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
    throw new Error("Elegí una imagen JPG, PNG, WEBP o GIF.");
  }
  if (file.size > 2 * 1024 * 1024) throw new Error("La imagen no puede superar los 2 MB.");
  return prepareImageCrop(
    file,
    512,
    512,
    positionX,
    positionY,
    zoom,
    "No se pudo preparar el logo.",
  );
}

async function prepareStoreCover(file: File, positionX: number, positionY: number, zoom: number) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type))
    throw new Error("Elegí una imagen JPG, PNG o WEBP.");
  if (file.size > 2 * 1024 * 1024) throw new Error("La portada no puede superar los 2 MB.");
  return prepareImageCrop(
    file,
    1440,
    258,
    positionX,
    positionY,
    zoom,
    "No se pudo preparar la portada.",
  );
}

async function prepareImageCrop(
  file: File,
  outputWidth: number,
  outputHeight: number,
  positionX: number,
  positionY: number,
  zoom: number,
  errorMessage: string,
) {
  const image = await createImageBitmap(file);
  const aspectRatio = outputWidth / outputHeight;
  const cropWidth = Math.min(image.width, image.height * aspectRatio) / zoom;
  const cropHeight = cropWidth / aspectRatio;
  const sourceX = (image.width - cropWidth) * (positionX / 100);
  const sourceY = (image.height - cropHeight) * (positionY / 100);
  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const context = canvas.getContext("2d");
  if (!context) {
    image.close();
    throw new Error(errorMessage);
  }
  context.drawImage(
    image,
    sourceX,
    sourceY,
    cropWidth,
    cropHeight,
    0,
    0,
    outputWidth,
    outputHeight,
  );
  image.close();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error(errorMessage));
      },
      "image/webp",
      0.82,
    );
  });
  if (blob.size > 2 * 1024 * 1024)
    throw new Error("La imagen optimizada supera los 2 MB. Probá con otra imagen.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error(errorMessage));
    reader.onerror = () => reject(new Error(errorMessage));
    reader.readAsDataURL(blob);
  });
}

type ImageEditorState = {
  kind: "cover" | "logo";
  file: File;
  previewUrl: string;
  positionX: number;
  positionY: number;
  zoom: number;
  naturalWidth: number;
  naturalHeight: number;
};

function getStoreBookingPath(name: string, code: string) {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const reservationCode = code.trim().toUpperCase();
  return slug && reservationCode ? `/${slug}/${encodeURIComponent(reservationCode)}` : "/reserva";
}

export function ProfessionalsManager() {
  const { isAuthenticated, isLoading, role, getIdToken } = useAppAuth();
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [savingProfessional, setSavingProfessional] = useState(false);
  const [deletingProfessionalId, setDeletingProfessionalId] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<Professional>>(defaultFormState);
  const [storeName, setStoreName] = useState(
    () => getAvailableStores().find((store) => store.code === getCurrentStoreCode())?.name ?? "",
  );
  const [storeCode, setStoreCode] = useState(getCurrentStoreCode());
  const [storeDraftLoaded, setStoreDraftLoaded] = useState(false);
  const [savingStore, setSavingStore] = useState(false);
  const [storeLogoDraft, setStoreLogoDraft] = useState("");
  const [savedStoreLogo, setSavedStoreLogo] = useState("");
  const [savingStoreLogo, setSavingStoreLogo] = useState(false);
  const [savingStoreProfile, setSavingStoreProfile] = useState(false);
  const [storeProfileOperation, setStoreProfileOperation] = useState<
    "save" | "upload" | "delete" | null
  >(null);
  const [storeLogoOperation, setStoreLogoOperation] = useState<"upload" | "delete" | null>(null);
  const [imageEditor, setImageEditor] = useState<ImageEditorState | null>(null);
  const [movingImage, setMovingImage] = useState(false);
  const [loadingLogoToAdjust, setLoadingLogoToAdjust] = useState(false);
  const [loadingCoverToAdjust, setLoadingCoverToAdjust] = useState(false);
  const [currentStoreCode, setCurrentStoreCode] = useState(getCurrentStoreCode());
  const [currentStoreName, setCurrentStoreName] = useState(
    () => getAvailableStores().find((store) => store.code === getCurrentStoreCode())?.name ?? "",
  );
  const [storeQrDialogOpen, setStoreQrDialogOpen] = useState(false);
  const [storeBookingUrl, setStoreBookingUrl] = useState("");
  const storeQrCanvasRef = useRef<HTMLCanvasElement>(null);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(emptyStoreSettings);
  const [loadingStoreSettings, setLoadingStoreSettings] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingCancellationPolicy, setSavingCancellationPolicy] = useState(false);
  const [savingReceiptSetting, setSavingReceiptSetting] = useState(false);
  const [savingPricingSettings, setSavingPricingSettings] = useState(false);
  const [couponOperation, setCouponOperation] = useState<{
    code: string;
    action: "add" | "activate" | "deactivate" | "delete";
  } | null>(null);
  const [newCouponCode, setNewCouponCode] = useState("");
  const [newCouponType, setNewCouponType] =
    useState<StoreDiscountCoupon["discountType"]>("percent");
  const [newCouponValue, setNewCouponValue] = useState(10);
  const [mercadoPagoPublicKey, setMercadoPagoPublicKey] = useState("");
  const [mercadoPagoAccessToken, setMercadoPagoAccessToken] = useState("");
  const [mercadoPagoPublicKeyConfigured, setMercadoPagoPublicKeyConfigured] = useState(false);
  const [mercadoPagoAccessTokenConfigured, setMercadoPagoAccessTokenConfigured] = useState(false);
  const [loadingMercadoPagoCredentials, setLoadingMercadoPagoCredentials] = useState(true);
  const [savingMercadoPagoCredentials, setSavingMercadoPagoCredentials] = useState(false);
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"schedule" | "services">("schedule");
  const [schedulePanel, setSchedulePanel] = useState<"weekly" | "exceptions">("weekly");
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [weeklyScheduleDraft, setWeeklyScheduleDraft] = useState<Professional["weeklySchedule"]>(
    [],
  );
  const [savingWeeklySchedule, setSavingWeeklySchedule] = useState(false);
  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);
  const [savingService, setSavingService] = useState(false);
  const [servicesListOpen, setServicesListOpen] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [serviceDraft, setServiceDraft] = useState<ProfessionalService>({
    id: "",
    name: "",
    duration: 0,
    price: 0,
  });
  const [scheduleDateDialogOpen, setScheduleDateDialogOpen] = useState(false);
  const [savingScheduleDate, setSavingScheduleDate] = useState(false);
  const [activeScheduleDate, setActiveScheduleDate] = useState<Date | undefined>();
  const [scheduleDateClosed, setScheduleDateClosed] = useState(false);
  const [scheduleDateStart, setScheduleDateStart] = useState("09:00");
  const [scheduleDateEnd, setScheduleDateEnd] = useState("18:00");
  const [scheduleDateCapacity, setScheduleDateCapacity] = useState(1);
  const professionalDialogTitleRef = useRef<HTMLHeadingElement>(null);
  const storeLogoInputRef = useRef<HTMLInputElement>(null);
  const storeCoverInputRef = useRef<HTMLInputElement>(null);
  const imageEditorFrameRef = useRef<HTMLDivElement>(null);
  const imageEditorImageRef = useRef<HTMLImageElement>(null);
  const imageDragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const load = () => setProfessionals(professionalStore.all());
    load();
    window.addEventListener("professionals:changed", load);
    return () => window.removeEventListener("professionals:changed", load);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!currentStoreCode || role !== "admin") {
      setMercadoPagoPublicKey("");
      setMercadoPagoAccessToken("");
      setMercadoPagoPublicKeyConfigured(false);
      setMercadoPagoAccessTokenConfigured(false);
      setLoadingMercadoPagoCredentials(false);
      return;
    }
    setLoadingMercadoPagoCredentials(true);
    void getStoreMercadoPagoCredentials()
      .then((credentials) => {
        if (cancelled) return;
        setMercadoPagoPublicKey("");
        setMercadoPagoAccessToken("");
        setMercadoPagoPublicKeyConfigured(credentials.publicKeyConfigured);
        setMercadoPagoAccessTokenConfigured(credentials.accessTokenConfigured);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          toast.error(
            error instanceof Error
              ? error.message
              : "No se pudieron cargar las credenciales de Mercado Pago.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoadingMercadoPagoCredentials(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentStoreCode, getIdToken, role]);

  useEffect(() => {
    const updateStore = (cloudReady = false) => {
      const code = getCurrentStoreCode();
      setCurrentStoreCode(code);
      const store = getAvailableStores().find((item) => item.code === code);
      if (store) {
        setCurrentStoreName(store.name);
        setStoreName(store.name);
        setStoreCode(store.code);
        setStoreSettings(store.settings ?? emptyStoreSettings);
        setStoreLogoDraft(store.logo ?? "");
        setSavedStoreLogo(store.logo ?? "");
        setLoadingStoreSettings(false);
      } else if (cloudReady || isCloudInitialized()) {
        setCurrentStoreName("");
        setStoreName("");
        setStoreCode("");
        setStoreDraftLoaded(true);
        setStoreSettings(emptyStoreSettings);
        setStoreLogoDraft("");
        setSavedStoreLogo("");
        setLoadingStoreSettings(false);
      }
      if (store || cloudReady || isCloudInitialized()) setStoreDraftLoaded(true);
    };
    const updateOnStoreChange = () => updateStore(true);
    const updateOnCloudReady = () => updateStore(true);
    updateStore();
    window.addEventListener("mi-turno-ya:store-changed", updateOnStoreChange);
    window.addEventListener("mi-turno-ya:cloud-ready", updateOnCloudReady);
    return () => {
      window.removeEventListener("mi-turno-ya:store-changed", updateOnStoreChange);
      window.removeEventListener("mi-turno-ya:cloud-ready", updateOnCloudReady);
    };
  }, []);

  async function saveSettings() {
    if (!storeSettings.transferHolder.trim()) {
      toast.error("El titular de la cuenta es obligatorio.");
      return;
    }
    if (!storeSettings.transferCbu.trim() && !storeSettings.transferAlias.trim()) {
      toast.error("Completá el CBU o el alias para recibir transferencias bancarias.");
      return;
    }
    setSavingSettings(true);
    try {
      const saved = await updateStoreSettings(storeSettings);
      setStoreSettings(saved);
      toast.success("Datos bancarios guardados.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudieron guardar los datos bancarios.",
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function saveCancellationPolicy() {
    setSavingCancellationPolicy(true);
    try {
      const saved = await updateStoreCancellationPolicy({
        noRefunds: storeSettings.noRefunds,
        allowRefunds: storeSettings.allowRefunds,
        refundPercent: storeSettings.refundPercent,
        cancellationWindowMinutes: storeSettings.cancellationWindowMinutes,
      });
      setStoreSettings((current) => ({ ...current, ...saved }));
      toast.success("Política de devolución guardada en la sucursal.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudieron guardar las políticas de cancelación.",
      );
    } finally {
      setSavingCancellationPolicy(false);
    }
  }

  async function saveReceiptSetting(acceptsReceipts: boolean) {
    if (savingReceiptSetting || !currentStoreCode) return;
    const previousValue = storeSettings.acceptsReceipts;
    setStoreSettings((current) => ({ ...current, acceptsReceipts }));
    setSavingReceiptSetting(true);
    try {
      const savedValue = await updateStoreReceiptSetting(acceptsReceipts);
      setStoreSettings((current) => ({ ...current, acceptsReceipts: savedValue }));
    } catch (error) {
      setStoreSettings((current) => ({ ...current, acceptsReceipts: previousValue }));
      toast.error(
        error instanceof Error ? error.message : "No se pudo guardar la configuración de recibos.",
      );
    } finally {
      setSavingReceiptSetting(false);
    }
  }

  async function persistDiscountCoupons(
    discountCoupons: StoreDiscountCoupon[],
    operation?: { code: string; action: "add" | "activate" | "deactivate" | "delete" },
  ) {
    setSavingPricingSettings(true);
    setCouponOperation(operation ?? null);
    try {
      const saved = await updateStorePricingSettings({
        discountCoupons,
        paymentPriceAdjustments: storeSettings.paymentPriceAdjustments,
      });
      setStoreSettings((current) => ({ ...current, ...saved }));
      toast.success(
        !operation
          ? "Cupón agregado y guardado."
          : operation.action === "add"
            ? "Cupón agregado y guardado."
            : operation.action === "activate"
              ? `Cupón ${operation.code} activado.`
              : operation.action === "deactivate"
                ? `Cupón ${operation.code} desactivado.`
                : `Cupón ${operation.code} eliminado.`,
      );
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudieron guardar los cupones.");
      return false;
    } finally {
      setSavingPricingSettings(false);
      setCouponOperation(null);
    }
  }

  async function addDiscountCoupon() {
    if (storeSettings.discountCoupons.length >= 50) {
      toast.error("La sucursal puede tener hasta 50 cupones configurados.");
      return;
    }
    const code = newCouponCode.trim().toLocaleUpperCase("es-AR");
    if (!/^[\p{L}\d_-]{3,32}$/u.test(code)) {
      toast.error("El código debe tener entre 3 y 32 letras, números, guiones o guiones bajos.");
      return;
    }
    if (storeSettings.discountCoupons.some((coupon) => coupon.code === code)) {
      toast.error("Ya existe un cupón con ese código.");
      return;
    }
    if (
      !Number.isInteger(newCouponValue) ||
      newCouponValue < 1 ||
      (newCouponType === "percent" && newCouponValue > 100) ||
      (newCouponType === "fixed" && newCouponValue > 100000000)
    ) {
      toast.error(
        newCouponType === "percent"
          ? "El porcentaje debe ser de 1 a 100."
          : newCouponValue > 100000000
            ? "El monto máximo de descuento es $100.000.000."
            : "El descuento debe ser un monto entero mayor a cero.",
      );
      return;
    }
    const discountCoupons = [
      ...storeSettings.discountCoupons,
      { code, discountType: newCouponType, discountValue: newCouponValue, active: true },
    ];
    if (await persistDiscountCoupons(discountCoupons, { code, action: "add" }))
      setNewCouponCode("");
  }

  function toggleDiscountCoupon(index: number) {
    const coupon = storeSettings.discountCoupons[index];
    if (!coupon) return;
    const discountCoupons = storeSettings.discountCoupons.map((coupon, couponIndex) =>
      couponIndex === index ? { ...coupon, active: !coupon.active } : coupon,
    );
    void persistDiscountCoupons(discountCoupons, {
      code: coupon.code,
      action: coupon.active ? "deactivate" : "activate",
    });
  }

  function deleteDiscountCoupon(index: number) {
    const coupon = storeSettings.discountCoupons[index];
    if (!coupon) return;
    const discountCoupons = storeSettings.discountCoupons.filter(
      (_, couponIndex) => couponIndex !== index,
    );
    void persistDiscountCoupons(discountCoupons, { code: coupon.code, action: "delete" });
  }

  function updatePaymentAdjustment(
    method: keyof PaymentPriceAdjustments,
    patch: Partial<PaymentPriceAdjustment>,
  ) {
    setStoreSettings((current) => ({
      ...current,
      paymentPriceAdjustments: {
        ...current.paymentPriceAdjustments,
        [method]: { ...current.paymentPriceAdjustments[method], ...patch },
      },
    }));
  }

  async function savePricingSettings() {
    const invalidAdjustment = Object.values(storeSettings.paymentPriceAdjustments).some(
      (adjustment) => adjustment.mode !== "none" && adjustment.percent < 1,
    );
    if (invalidAdjustment) {
      toast.error("Indicá un porcentaje entre 1 y 100 para cada ajuste activo.");
      return;
    }
    setSavingPricingSettings(true);
    try {
      const saved = await updateStorePricingSettings({
        discountCoupons: storeSettings.discountCoupons,
        paymentPriceAdjustments: storeSettings.paymentPriceAdjustments,
      });
      setStoreSettings((current) => ({ ...current, ...saved }));
      toast.success("Descuentos y ajustes de precios guardados.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo guardar la configuración de precios.",
      );
    } finally {
      setSavingPricingSettings(false);
    }
  }

  async function saveMercadoPagoCredentials() {
    if (!mercadoPagoPublicKey.trim() && !mercadoPagoPublicKeyConfigured) {
      toast.error("Ingresá la Public Key de Mercado Pago.");
      return;
    }
    if (!mercadoPagoAccessToken.trim() && !mercadoPagoAccessTokenConfigured) {
      toast.error("Ingresá el Access Token de Mercado Pago.");
      return;
    }
    setSavingMercadoPagoCredentials(true);
    try {
      const saved = await saveStoreMercadoPagoCredentials(
        mercadoPagoPublicKey,
        mercadoPagoAccessToken,
      );
      setMercadoPagoPublicKey("");
      setMercadoPagoAccessToken("");
      setMercadoPagoPublicKeyConfigured(saved.publicKeyConfigured);
      setMercadoPagoAccessTokenConfigured(saved.accessTokenConfigured);
      toast.success("Credenciales de Mercado Pago guardadas para esta sucursal.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudieron guardar las credenciales de Mercado Pago.",
      );
    } finally {
      setSavingMercadoPagoCredentials(false);
    }
  }

  async function saveStoreProfile() {
    setSavingStoreProfile(true);
    setStoreProfileOperation("save");
    try {
      const saved = await persistStoreProfile(storeSettings.coverImage);
      setStoreSettings(saved);
      toast.success(
        saved.googleRating
          ? "Perfil guardado y reseñas de Google Maps actualizadas."
          : "Perfil de la sucursal guardado.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo guardar el perfil de la sucursal.",
      );
    } finally {
      setSavingStoreProfile(false);
      setStoreProfileOperation(null);
    }
  }

  async function persistStoreProfile(coverImage: string) {
    return updateStoreProfile({
      contact: {
        street: storeSettings.street,
        height: storeSettings.height,
        city: storeSettings.city,
        province: storeSettings.province,
        postalCode: storeSettings.postalCode,
        whatsapp: storeSettings.whatsapp,
        instagram: storeSettings.instagram,
      },
      description: storeSettings.description,
      googleMapsUrl: storeSettings.googleMapsUrl,
      googleReviewUrl: storeSettings.googleReviewUrl,
      coverImage,
    });
  }

  function openImageEditor(file: File, kind: ImageEditorState["kind"]) {
    if (imageEditor) URL.revokeObjectURL(imageEditor.previewUrl);
    setImageEditor({
      kind,
      file,
      previewUrl: URL.createObjectURL(file),
      positionX: 50,
      positionY: 50,
      zoom: 1,
      naturalWidth: 0,
      naturalHeight: 0,
    });
  }

  async function openSavedImageEditor(kind: ImageEditorState["kind"], imageUrl: string) {
    if (!imageUrl || loadingLogoToAdjust || loadingCoverToAdjust) return;
    const setLoading = kind === "logo" ? setLoadingLogoToAdjust : setLoadingCoverToAdjust;
    setLoading(true);
    try {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error("No se pudo abrir la imagen para moverla.");
      const blob = await response.blob();
      const type = blob.type || "image/webp";
      openImageEditor(new File([blob], `${kind}.${type.split("/")[1] || "webp"}`, { type }), kind);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo abrir la imagen para moverla.",
      );
    } finally {
      setLoading(false);
    }
  }

  function closeImageEditor() {
    if (movingImage) return;
    if (imageEditor) URL.revokeObjectURL(imageEditor.previewUrl);
    setImageEditor(null);
    imageDragRef.current = null;
  }

  function handleImagePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!imageEditor) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    imageDragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function handleImagePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = imageDragRef.current;
    const frame = imageEditorFrameRef.current;
    const image = imageEditorImageRef.current;
    if (!imageEditor || !drag || drag.pointerId !== event.pointerId || !frame || !image) return;

    const frameRect = frame.getBoundingClientRect();
    const aspectRatio = imageEditor.kind === "cover" ? 1440 / 258 : 1;
    const sourceRatio = image.naturalWidth / image.naturalHeight;
    const baseWidthRatio = sourceRatio > aspectRatio ? sourceRatio / aspectRatio : 1;
    const baseHeightRatio = sourceRatio < aspectRatio ? aspectRatio / sourceRatio : 1;
    const overflowX = Math.max(0, frameRect.width * (baseWidthRatio * imageEditor.zoom - 1));
    const overflowY = Math.max(0, frameRect.height * (baseHeightRatio * imageEditor.zoom - 1));
    const deltaX = event.clientX - drag.x;
    const deltaY = event.clientY - drag.y;
    imageDragRef.current = { ...drag, x: event.clientX, y: event.clientY };
    setImageEditor((current) => {
      if (!current) return current;
      return {
        ...current,
        positionX: Math.max(
          0,
          Math.min(100, current.positionX - (overflowX ? (deltaX / overflowX) * 100 : 0)),
        ),
        positionY: Math.max(
          0,
          Math.min(100, current.positionY - (overflowY ? (deltaY / overflowY) * 100 : 0)),
        ),
      };
    });
  }

  function handleImagePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (imageDragRef.current?.pointerId === event.pointerId) imageDragRef.current = null;
  }

  async function saveImageEditorPosition() {
    if (!imageEditor || movingImage) return;
    const editor = imageEditor;
    setMovingImage(true);
    try {
      if (editor.kind === "cover") {
        const coverImage = await prepareStoreCover(
          editor.file,
          editor.positionX,
          editor.positionY,
          editor.zoom,
        );
        const saved = await persistStoreProfile(coverImage);
        setStoreSettings(saved);
        toast.success("Portada acomodada y guardada.");
      } else {
        const logo = await prepareStoreLogo(
          editor.file,
          editor.positionX,
          editor.positionY,
          editor.zoom,
        );
        const saved = await updateStoreLogo(logo);
        setStoreLogoDraft(saved);
        setSavedStoreLogo(saved);
        toast.success("Logo acomodado y guardado.");
      }
      URL.revokeObjectURL(editor.previewUrl);
      setImageEditor(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar la posición.");
    } finally {
      setMovingImage(false);
    }
  }

  async function removeStoreCover() {
    if (savingStoreProfile) return;
    setSavingStoreProfile(true);
    setStoreProfileOperation("delete");
    try {
      const saved = await persistStoreProfile("");
      setStoreSettings(saved);
      toast.success("Portada eliminada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar la portada.");
    } finally {
      setSavingStoreProfile(false);
      setStoreProfileOperation(null);
    }
  }

  async function handleStoreCoverFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (savingStoreProfile) return;
    try {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type))
        throw new Error("Elegí una imagen JPG, PNG o WEBP.");
      if (file.size > 2 * 1024 * 1024) throw new Error("La portada no puede superar los 2 MB.");
      openImageEditor(file, "cover");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo preparar la portada.");
    }
  }

  const selectedProfessional = useMemo(
    () => professionals.find((p) => p.id === editingId) ?? null,
    [professionals, editingId],
  );
  const hasProfessionalChanges = Boolean(
    selectedProfessional &&
    JSON.stringify(professionalPayload(form)) !==
      JSON.stringify(professionalPayload(selectedProfessional)),
  );
  const canSaveProfessional = Boolean(
    form.name?.trim() && form.specialty?.trim() && (!editingId || hasProfessionalChanges),
  );

  useEffect(() => {
    if (selectedProfessional) {
      setForm({
        name: selectedProfessional.name,
        specialty: selectedProfessional.specialty,
        address: selectedProfessional.address ?? "",
        availableSlots: selectedProfessional.availableSlots,
        services: selectedProfessional.services,
        scheduleDates: selectedProfessional.scheduleDates ?? [],
        weeklySchedule: selectedProfessional.weeklySchedule ?? [],
      });
    } else {
      setForm(defaultFormState);
    }
  }, [selectedProfessional]);

  function openScheduleDialog(panel: "weekly" | "exceptions") {
    setViewMode("schedule");
    setSchedulePanel(panel);
    if (panel === "weekly") setWeeklyScheduleDraft(form.weeklySchedule ?? []);
    setDetailDialogOpen(true);
  }

  function openViewDialog(mode: "schedule" | "services") {
    setViewMode(mode);
    setViewDialogOpen(true);
  }

  function openDetailDialog(mode: "schedule" | "services") {
    setViewMode(mode);
    if (mode === "schedule" && schedulePanel === "weekly")
      setWeeklyScheduleDraft(form.weeklySchedule ?? []);
    setDetailDialogOpen(true);
  }

  function openNewServiceDialog() {
    setEditingServiceId(null);
    setServiceDraft({
      id: crypto.randomUUID(),
      name: "",
      duration: 0,
      price: 0,
      isFullDay: false,
      usesRanges: false,
      weeklyRanges: [],
      dateRanges: [],
    });
    setServiceDialogOpen(true);
  }

  function openEditServiceDialog(service: ProfessionalService) {
    setEditingServiceId(service.id);
    setServiceDraft({
      ...service,
      isFullDay: service.isFullDay ?? false,
      usesRanges:
        service.usesRanges ??
        Boolean(
          service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length,
        ),
      weeklyRanges: service.weeklyRanges ?? [],
      dateRanges: service.dateRanges ?? [],
    });
    setServiceDialogOpen(true);
  }

  function professionalPayload(source: Partial<Professional>): Omit<Professional, "id"> {
    return {
      name: source.name?.trim() ?? "",
      specialty: source.specialty?.trim() ?? "",
      address: source.address?.trim() ?? "",
      availableSlots: source.availableSlots ?? [],
      services: source.services ?? [],
      scheduleDates: source.scheduleDates ?? [],
      weeklySchedule: source.weeklySchedule ?? [],
    };
  }

  async function saveExistingProfessionalDraft(nextForm: Partial<Professional>, message: string) {
    if (!nextForm.name?.trim() || !nextForm.specialty?.trim()) {
      toast.error("Completá el nombre y el rubro antes de guardar servicios u horarios.");
      return false;
    }
    if (editingId) {
      await professionalStore.update(editingId, professionalPayload(nextForm));
    } else {
      const created = await professionalStore.add(professionalPayload(nextForm));
      setEditingId(created.id);
    }
    setProfessionals(professionalStore.all());
    toast.success(message);
    return true;
  }

  async function saveServiceDraft() {
    if (savingService) return false;
    const name = serviceDraft.name.trim();
    const rangeDrafts = getServiceRangeDrafts(
      form,
      serviceDraft.weeklyRanges ?? [],
      serviceDraft.dateRanges ?? [],
    );
    const rangesError = serviceDraft.usesRanges
      ? getServiceRangesConfigurationError(rangeDrafts.weeklyRanges, rangeDrafts.dateRanges, form)
      : null;
    if (
      !name ||
      rangesError ||
      (!serviceDraft.isFullDay &&
        !serviceDraft.usesRanges &&
        (!Number.isInteger(serviceDraft.duration) ||
          serviceDraft.duration < 1 ||
          serviceDraft.duration > 1440)) ||
      serviceDraft.price <= 0
    ) {
      toast.error(
        rangesError ??
          (serviceDraft.isFullDay
            ? "Completá el nombre y un precio mayor a cero."
            : "Completá el nombre, una duración válida y un precio mayor a cero."),
      );
      return false;
    }
    const nextService = {
      ...serviceDraft,
      name,
      duration: serviceDraft.isFullDay || serviceDraft.usesRanges ? 0 : serviceDraft.duration,
      ...(serviceDraft.usesRanges ? rangeDrafts : {}),
      ranges: undefined,
    };
    const nextForm = {
      ...form,
      services: editingServiceId
        ? (form.services ?? []).map((service) =>
            service.id === editingServiceId ? nextService : service,
          )
        : [...(form.services ?? []), nextService],
    };
    setSavingService(true);
    try {
      const saved = await saveExistingProfessionalDraft(nextForm, "Servicio guardado.");
      if (!saved) return false;
      setForm(nextForm);
      setServiceDialogOpen(false);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el servicio.");
      return false;
    } finally {
      setSavingService(false);
    }
  }

  function handleServiceDialogChange(open: boolean) {
    if (!open && savingService) return;
    setServiceDialogOpen(open);
  }

  async function removeService(id: string) {
    const nextForm = {
      ...form,
      services: (form.services ?? []).filter((service) => service.id !== id),
    };
    setForm(nextForm);
    try {
      if (editingId)
        await saveExistingProfessionalDraft(nextForm, "Servicio eliminado y cambios guardados.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar el servicio.");
    }
  }

  async function performSaveProfessional() {
    if (!form.name?.trim() || !form.specialty?.trim()) {
      toast.error("Completá nombre y rubro.");
      return;
    }
    if (editingId && !hasProfessionalChanges) return;
    const identity = { name: form.name.trim(), specialty: form.specialty.trim() };
    if (editingId) {
      await professionalStore.update(editingId, identity);
      toast.success("Profesional actualizado.");
    } else {
      await professionalStore.add({
        ...identity,
        address: "",
        availableSlots: [],
        services: [],
        scheduleDates: [],
        weeklySchedule: [],
      });
      toast.success("Profesional agregado.");
    }
    setProfessionals(professionalStore.all());
    setShowForm(false);
  }

  async function saveProfessional() {
    if (savingProfessional) return;
    setSavingProfessional(true);
    try {
      await performSaveProfessional();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el profesional.");
    } finally {
      setSavingProfessional(false);
    }
  }

  async function saveStore() {
    setSavingStore(true);
    try {
      const created = await createStore(storeName, storeCode);
      setCurrentStoreCode(created.code);
      setCurrentStoreName(created.name);
      setStoreName(created.name);
      setStoreCode(created.code);
      setProfessionals(professionalStore.all());
      toast.success(`Sucursal ${created.name} guardada con el código ${created.code}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo crear la sucursal.");
    } finally {
      setSavingStore(false);
    }
  }

  async function copyStoreBookingLink() {
    const url = new URL(
      getStoreBookingPath(currentStoreName, currentStoreCode),
      window.location.origin,
    ).toString();
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link de reserva copiado.");
    } catch {
      toast.error("No se pudo copiar el link de reserva.");
    }
  }

  function openStoreQrDialog() {
    const url = new URL(
      getStoreBookingPath(currentStoreName, currentStoreCode),
      window.location.origin,
    ).toString();
    setStoreBookingUrl(url);
    setStoreQrDialogOpen(true);
  }

  function downloadStoreQrCode() {
    const canvas = storeQrCanvasRef.current;
    if (!canvas) {
      toast.error("El código QR todavía no está listo.");
      return;
    }

    try {
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      const code = currentStoreCode.toLowerCase().replace(/[^a-z0-9_-]/g, "") || "sucursal";
      link.download = `qr-${code}.png`;
      link.click();
    } catch {
      toast.error("No se pudo descargar el código QR.");
    }
  }

  async function removeBranchLogo() {
    if (savingStoreLogo) return;
    setSavingStoreLogo(true);
    setStoreLogoOperation("delete");
    try {
      await updateStoreLogo("");
      setStoreLogoDraft("");
      setSavedStoreLogo("");
      toast.success("Logo de la sucursal eliminado.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo quitar el logo de la sucursal.",
      );
    } finally {
      setSavingStoreLogo(false);
      setStoreLogoOperation(null);
    }
  }

  async function handleStoreLogoFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || savingStoreLogo) return;
    try {
      if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type))
        throw new Error("Elegí una imagen JPG, PNG, WEBP o GIF.");
      if (file.size > 2 * 1024 * 1024) throw new Error("La imagen no puede superar los 2 MB.");
      openImageEditor(file, "logo");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo preparar el logo.");
    }
  }

  async function deleteProfessional(id: string) {
    if (deletingProfessionalId) return;
    setDeletingProfessionalId(id);
    try {
      await professionalStore.remove(id);
      setProfessionals(professionalStore.all());
      setShowForm(false);
      toast.success("Profesional eliminado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar el profesional.");
    } finally {
      setDeletingProfessionalId(null);
    }
  }

  function requestDeleteProfessional(id: string) {
    void deleteProfessional(id);
  }

  function updateService(index: number, service: Partial<ProfessionalService>) {
    const services = [...(form.services ?? [])];
    services[index] = { ...services[index], ...service } as ProfessionalService;
    setForm({ ...form, services });
  }

  function updateScheduleDate(
    index: number,
    data: Partial<{ date: string; start: string; end: string }>,
  ) {
    const scheduleDates = [...(form.scheduleDates ?? [])];
    scheduleDates[index] = { ...scheduleDates[index], ...data };
    setForm({ ...form, scheduleDates });
  }

  function setWeeklyDay(
    dayOfWeek: number,
    changes: Partial<{ closed: boolean; start: string; end: string; capacity: number }>,
  ) {
    const current = weeklyScheduleDraft ?? [];
    const existing = current.find((entry) => entry.dayOfWeek === dayOfWeek);
    const next = existing
      ? current.map((entry) => (entry.dayOfWeek === dayOfWeek ? { ...entry, ...changes } : entry))
      : [
          ...current,
          { dayOfWeek, closed: true, start: "09:00", end: "18:00", capacity: 1, ...changes },
        ];
    setWeeklyScheduleDraft(next);
  }

  function openScheduleDate(date: Date) {
    const dateKey = format(date, "yyyy-MM-dd");
    const override = form.scheduleDates?.find((entry) => entry.date === dateKey);
    const weekly = form.weeklySchedule?.find((entry) => entry.dayOfWeek === getDay(date));
    setActiveScheduleDate(date);
    setScheduleDateClosed(override ? Boolean(override.closed) : weekly ? weekly.closed : true);
    setScheduleDateStart(override?.start || weekly?.start || "09:00");
    setScheduleDateEnd(override?.end || weekly?.end || "18:00");
    setScheduleDateCapacity(override?.capacity ?? weekly?.capacity ?? 1);
    setScheduleDateDialogOpen(true);
  }

  async function saveScheduleDate() {
    if (!activeScheduleDate) return;
    if (!scheduleDateClosed && scheduleDateStart >= scheduleDateEnd) {
      toast.error("La hora de fin debe ser posterior a la hora de inicio.");
      return;
    }
    if (
      !scheduleDateClosed &&
      (!Number.isInteger(scheduleDateCapacity) ||
        scheduleDateCapacity < 1 ||
        scheduleDateCapacity > 20)
    ) {
      toast.error("La cantidad de turnos simultáneos debe estar entre 1 y 20.");
      return;
    }
    const dateKey = format(activeScheduleDate, "yyyy-MM-dd");
    const nextEntry = {
      date: dateKey,
      start: scheduleDateStart,
      end: scheduleDateEnd,
      closed: scheduleDateClosed,
      capacity: scheduleDateCapacity,
    };
    const nextForm = {
      ...form,
      scheduleDates: [
        ...(form.scheduleDates ?? []).filter((entry) => entry.date !== dateKey),
        nextEntry,
      ].sort((a, b) => a.date.localeCompare(b.date)),
    };
    setSavingScheduleDate(true);
    try {
      const saved = await saveExistingProfessionalDraft(nextForm, "Horario de la fecha guardado.");
      if (!saved) return;
      setForm(nextForm);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el horario.");
      return;
    } finally {
      setSavingScheduleDate(false);
    }
    setScheduleDateDialogOpen(false);
  }

  function handleScheduleDateDialogChange(open: boolean) {
    if (!open && savingScheduleDate) return;
    setScheduleDateDialogOpen(open);
  }

  async function saveWeeklySchedule() {
    const hasInvalidHours = (weeklyScheduleDraft ?? []).some(
      (entry) => !entry.closed && entry.start >= entry.end,
    );
    const hasInvalidCapacity = (weeklyScheduleDraft ?? []).some(
      (entry) =>
        !Number.isInteger(entry.capacity ?? 1) ||
        (entry.capacity ?? 1) < 1 ||
        (entry.capacity ?? 1) > 20,
    );
    if (hasInvalidHours) {
      toast.error("En cada día abierto, la hora de fin debe ser posterior a la hora de inicio.");
      return;
    }
    if (hasInvalidCapacity) {
      toast.error("La cantidad de turnos simultáneos debe estar entre 1 y 20.");
      return;
    }
    const nextForm = { ...form, weeklySchedule: weeklyScheduleDraft ?? [] };
    setSavingWeeklySchedule(true);
    try {
      const saved = await saveExistingProfessionalDraft(nextForm, "Horarios semanales guardados.");
      if (!saved) return;
      setForm(nextForm);
      setDetailDialogOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudieron guardar los horarios.");
    } finally {
      setSavingWeeklySchedule(false);
    }
  }

  function closeDetailDialog(open: boolean) {
    if (!open && savingWeeklySchedule) return;
    if (!open && viewMode === "schedule" && schedulePanel === "weekly") {
      setWeeklyScheduleDraft(form.weeklySchedule ?? []);
    }
    setDetailDialogOpen(open);
  }

  function isDateClosed(date: Date) {
    const dateKey = format(date, "yyyy-MM-dd");
    const override = form.scheduleDates?.find((entry) => entry.date === dateKey);
    if (override) return Boolean(override.closed);
    if (!form.weeklySchedule?.length) return false;
    return form.weeklySchedule.find((entry) => entry.dayOfWeek === getDay(date))?.closed ?? true;
  }

  function isDateCustomSchedule(date: Date) {
    const dateKey = format(date, "yyyy-MM-dd");
    const override = form.scheduleDates?.find((entry) => entry.date === dateKey);
    if (!override || override.closed) return false;
    const weekly = form.weeklySchedule?.find((entry) => entry.dayOfWeek === getDay(date));
    return (
      !weekly || weekly.closed || override.start !== weekly.start || override.end !== weekly.end
    );
  }

  function addScheduleDate() {
    setForm({
      ...form,
      scheduleDates: [...(form.scheduleDates ?? []), { date: "", start: "09:00", end: "18:00" }],
    });
  }

  function removeScheduleDate(index: number) {
    const scheduleDates = [...(form.scheduleDates ?? [])];
    scheduleDates.splice(index, 1);
    setForm({ ...form, scheduleDates });
  }

  function addServiceRow() {
    setForm({
      ...form,
      services: [
        ...(form.services ?? []),
        {
          id: crypto.randomUUID(),
          name: "",
          duration: 0,
          price: 0,
          isFullDay: false,
          usesRanges: false,
          weeklyRanges: [],
          dateRanges: [],
        },
      ],
    });
  }

  function removeServiceRow(index: number) {
    const services = [...(form.services ?? [])];
    services.splice(index, 1);
    setForm({ ...form, services });
  }

  const imageFrameAspect = imageEditor?.kind === "cover" ? 1440 / 258 : 1;
  const editorSourceAspect =
    imageEditor?.naturalWidth && imageEditor.naturalHeight
      ? imageEditor.naturalWidth / imageEditor.naturalHeight
      : imageFrameAspect;
  const editorWidthPercent =
    Math.max(100, (editorSourceAspect / imageFrameAspect) * 100) * (imageEditor?.zoom ?? 1);
  const editorHeightPercent =
    Math.max(100, (imageFrameAspect / editorSourceAspect) * 100) * (imageEditor?.zoom ?? 1);
  const editorLeftPercent = (100 - editorWidthPercent) * ((imageEditor?.positionX ?? 50) / 100);
  const editorTopPercent = (100 - editorHeightPercent) * ((imageEditor?.positionY ?? 50) / 100);

  if (isLoading) return <LoadingScreen message="Preparando tus profesionales" />;
  if (!isAuthenticated || role !== "admin")
    return (
      <>
        <SiteHeader />
        <AuthRequired role="admin" title="Profesionales" />
      </>
    );

  return (
    <div className="min-h-screen bg-gradient-dark">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
        <div className="w-full space-y-6">
          <section className="w-full rounded-3xl border border-gold/30 bg-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-widest text-gold">Sucursal</p>
                <h2 className="mt-1 font-display text-2xl font-semibold">
                  Tu sucursal y código de reserva
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Sucursal actual:{" "}
                  <strong className="text-gold">
                    {currentStoreName || (storeDraftLoaded ? "—" : "Cargando...")}
                  </strong>{" "}
                  · Código:{" "}
                  <strong className="text-gold">
                    {currentStoreCode || (storeDraftLoaded ? "—" : "Cargando...")}
                  </strong>
                  {currentStoreName.trim() && currentStoreCode.trim() && (
                    <>
                      {" · "}
                      <a
                        href={getStoreBookingPath(currentStoreName, currentStoreCode)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-gold underline-offset-4 hover:underline"
                      >
                        Link para sacar turno
                      </a>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Copiar link para sacar turno"
                        title="Copiar link para sacar turno"
                        className="ml-1 inline-flex h-7 w-7 text-gold hover:bg-gold/10 hover:text-gold"
                        onClick={() => void copyStoreBookingLink()}
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Mostrar código QR para sacar turno"
                        title="Mostrar código QR para sacar turno"
                        className="inline-flex h-7 w-7 text-gold hover:bg-gold/10 hover:text-gold"
                        onClick={openStoreQrDialog}
                      >
                        <QrCode className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-border bg-background p-4">
              <Checkbox
                id="accepts-receipts"
                checked={storeSettings.acceptsReceipts}
                disabled={
                  loadingStoreSettings || savingReceiptSetting || savingStore || !currentStoreCode
                }
                onCheckedChange={(checked) => void saveReceiptSetting(checked === true)}
              />
              <div className="space-y-1">
                <Label htmlFor="accepts-receipts" className="cursor-pointer text-sm font-medium">
                  ¿Acepta generar remito?
                </Label>
                <p className="text-sm text-muted-foreground">
                  Si lo activás, tus clientes podrán solicitar un comprobante al reservar. Se guarda
                  automáticamente al cambiarlo.
                </p>
                {savingReceiptSetting && (
                  <p className="text-xs text-muted-foreground" role="status">
                    Guardando…
                  </p>
                )}
                {storeSettings.acceptsReceipts && (
                  <Button asChild type="button" variant="outline" className="mt-2">
                    <a
                      href="https://manda-remito.vercel.app/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Generar remito
                    </a>
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-5 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
              <Field label="Nombre de la sucursal">
                <Input
                  id="store-name"
                  disabled={!storeDraftLoaded}
                  value={storeName}
                  onChange={(event) => setStoreName(event.target.value)}
                  placeholder={storeDraftLoaded ? "Ej. Mi Sucursal" : "Cargando..."}
                  maxLength={100}
                />
              </Field>
              <Field label="Código de reserva">
                <Input
                  id="store-code"
                  disabled={!storeDraftLoaded}
                  value={storeCode}
                  onChange={(event) =>
                    setStoreCode(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))
                  }
                  placeholder={storeDraftLoaded ? "Ej. BARBER01" : "Cargando..."}
                  maxLength={20}
                />
              </Field>
              <Button
                disabled={
                  !storeDraftLoaded ||
                  savingStore ||
                  storeName.trim().length < 2 ||
                  storeCode.trim().length < 3
                }
                className="bg-gold text-primary-foreground hover:bg-gold-soft"
                onClick={() => void saveStore()}
              >
                {savingStore ? "Guardando…" : "Guardar sucursal"}
              </Button>
            </div>
            <div className="mt-4 flex flex-col gap-4 rounded-2xl border border-border bg-background/60 p-4 sm:flex-row sm:items-center">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-gold/30 bg-background p-1">
                {!storeDraftLoaded ? (
                  <span className="text-xs text-muted-foreground">Cargando...</span>
                ) : storeLogoDraft ? (
                  <img
                    src={storeLogoDraft}
                    alt={`Logo de ${currentStoreName || "la sucursal"}`}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <ImagePlus aria-hidden="true" className="h-8 w-8 text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-medium">Logo de la sucursal</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Opcional · JPG, PNG o WEBP · hasta 2 MB.
                </p>
              </div>
              <input
                ref={storeLogoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(event) => void handleStoreLogoFile(event)}
              />
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {savedStoreLogo && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingStoreLogo || movingImage || loadingLogoToAdjust}
                    onClick={() => void openSavedImageEditor("logo", savedStoreLogo)}
                  >
                    {loadingLogoToAdjust ? "Cargando…" : "Ajustar"}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    !storeDraftLoaded || !currentStoreCode || savingStoreLogo || movingImage
                  }
                  onClick={() => storeLogoInputRef.current?.click()}
                >
                  <ImagePlus className="mr-2 h-4 w-4" />
                  {storeLogoOperation === "upload"
                    ? savedStoreLogo
                      ? "Cambiando logo..."
                      : "Agregando logo..."
                    : savedStoreLogo
                      ? "Cambiar logo"
                      : "Agregar logo"}
                </Button>
                {savedStoreLogo && (
                  <Button
                    type="button"
                    variant="outline"
                    className="border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 hover:text-red-200"
                    disabled={!storeDraftLoaded || savingStoreLogo || movingImage}
                    onClick={() => void removeBranchLogo()}
                  >
                    {storeLogoOperation === "delete" ? "Eliminando..." : "Eliminar"}
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-background/60">
              {storeSettings.coverImage ? (
                <img
                  src={storeSettings.coverImage}
                  alt={`Portada de ${currentStoreName || "la sucursal"}`}
                  className="aspect-240/43 w-full object-cover"
                />
              ) : (
                <div className="flex h-32 items-center justify-center bg-linear-to-r from-gold/10 via-background to-gold/10 text-sm text-muted-foreground">
                  Sin portada configurada
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <h3 className="font-medium">Portada de la sucursal</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Opcional · JPG, PNG o WEBP · hasta 2 MB.
                  </p>
                </div>
                <input
                  ref={storeCoverInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(event) => void handleStoreCoverFile(event)}
                />
                <div className="flex flex-wrap gap-2">
                  {storeSettings.coverImage && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={savingStoreProfile || movingImage || loadingCoverToAdjust}
                      onClick={() => void openSavedImageEditor("cover", storeSettings.coverImage)}
                    >
                      {loadingCoverToAdjust ? "Cargando…" : "Ajustar"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!storeDraftLoaded || savingStoreProfile || movingImage}
                    onClick={() => storeCoverInputRef.current?.click()}
                  >
                    <ImagePlus className="mr-2 h-4 w-4" />
                    {storeProfileOperation === "upload"
                      ? storeSettings.coverImage
                        ? "Cambiando portada..."
                        : "Agregando portada..."
                      : storeSettings.coverImage
                        ? "Cambiar portada"
                        : "Agregar portada"}
                  </Button>
                  {storeSettings.coverImage && (
                    <Button
                      type="button"
                      variant="outline"
                      className="border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 hover:text-red-200"
                      disabled={savingStoreProfile || movingImage}
                      onClick={() => void removeStoreCover()}
                    >
                      {storeProfileOperation === "delete" ? "Eliminando..." : "Eliminar"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              El código debe tener entre 3 y 20 caracteres (letras, números, guion o guion bajo). El
              código es único, compartilo con tus clientes para que encuentren tu sucursal al
              reservar.
            </p>
          </section>

          <section className="rounded-3xl border border-gold/30 bg-card p-6">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-widest text-gold">Lista</p>
                <h2 className="font-display text-2xl font-semibold">Profesionales existentes</h2>
                {professionals.length > 0 && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Seleccioná un profesional para modificarlo o eliminarlo.
                  </p>
                )}
              </div>
              <Button
                onClick={() => {
                  setEditingId(null);
                  setShowForm(true);
                  setForm(defaultFormState);
                }}
                className="bg-gold text-primary-foreground hover:bg-gold-soft"
              >
                Nuevo profesional
              </Button>
            </div>
            <div className="space-y-4">
              {professionals.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay profesionales cargados.</p>
              ) : (
                professionals.map((professional) => (
                  <div
                    key={professional.id}
                    className="rounded-2xl border border-border bg-background/80 p-4 hover:border-gold/30"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{professional.name}</span>
                          {professional.isTest && (
                            <span className="rounded-full bg-yellow-500/10 px-2 py-1 text-[11px] font-semibold uppercase tracking-[.2em] text-yellow-700">
                              Prueba
                            </span>
                          )}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {professional.specialty}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {professional.isTest ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled
                            className="cursor-not-allowed opacity-50"
                          >
                            No se puede modificar
                          </Button>
                        ) : (
                          <Button
                            variant="default"
                            size="sm"
                            className="bg-gold text-primary-foreground hover:bg-gold-soft"
                            onClick={() => {
                              setViewDialogOpen(false);
                              setDetailDialogOpen(false);
                              setEditingId(professional.id);
                              setShowForm(true);
                            }}
                          >
                            Modificar
                          </Button>
                        )}
                        {professional.isTest ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled
                            className="cursor-not-allowed opacity-50"
                          >
                            No se puede borrar
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            className="border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 hover:text-red-200"
                            disabled={deletingProfessionalId === professional.id}
                            onClick={() => requestDeleteProfessional(professional.id)}
                          >
                            {deletingProfessionalId === professional.id
                              ? "Eliminando..."
                              : "Eliminar"}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-gold/30 bg-card p-6">
            <div className="mb-5">
              <p className="text-xs uppercase tracking-widest text-gold">Información</p>
              <h2 className="mt-1 font-display text-2xl font-semibold">Sobre la sucursal</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Dirección, contacto e información de la sucursal.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Calle">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.street}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, street: event.target.value })
                  }
                  maxLength={150}
                  placeholder={loadingStoreSettings ? "Cargando..." : "Nombre de la calle"}
                />
              </Field>
              <Field label="Altura">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.height}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, height: event.target.value })
                  }
                  maxLength={20}
                  placeholder={loadingStoreSettings ? "Cargando..." : "Número"}
                />
              </Field>
              <Field label="Ciudad">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.city}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, city: event.target.value })
                  }
                  maxLength={100}
                  placeholder={loadingStoreSettings ? "Cargando..." : "Ciudad"}
                />
              </Field>
              <Field label="Código postal">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.postalCode}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, postalCode: event.target.value })
                  }
                  maxLength={20}
                  placeholder={loadingStoreSettings ? "Cargando..." : "Código postal"}
                />
              </Field>
              <Field label="Provincia">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.province}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, province: event.target.value })
                  }
                  maxLength={100}
                  placeholder={loadingStoreSettings ? "Cargando..." : "Provincia"}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Información de la sucursal (opcional)">
                  <Textarea
                    disabled={loadingStoreSettings}
                    value={storeSettings.description}
                    onChange={(event) =>
                      setStoreSettings({ ...storeSettings, description: event.target.value })
                    }
                    maxLength={2000}
                    placeholder="Contá algo sobre el lugar, servicios o indicaciones para llegar"
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Enlace de Google Maps (opcional)">
                  <Input
                    type="url"
                    disabled={loadingStoreSettings}
                    value={storeSettings.googleMapsUrl}
                    onChange={(event) =>
                      setStoreSettings({ ...storeSettings, googleMapsUrl: event.target.value })
                    }
                    maxLength={2048}
                    placeholder="https://maps.google.com/..."
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Se mostrará un enlace al lugar. Las estrellas y cantidad de reseñas se importan
                    con GOOGLE_MAPS_API_KEY configurada en el servidor.
                  </p>
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Escribir una reseña (opcional)">
                  <Input
                    type="url"
                    disabled={loadingStoreSettings}
                    value={storeSettings.googleReviewUrl}
                    onChange={(event) =>
                      setStoreSettings({ ...storeSettings, googleReviewUrl: event.target.value })
                    }
                    maxLength={2048}
                    placeholder="https://g.page/r/.../review"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Enlace directo al formulario para dejar una reseña.
                  </p>
                </Field>
              </div>
              <Field label="WhatsApp">
                <Input
                  type="tel"
                  disabled={loadingStoreSettings}
                  value={storeSettings.whatsapp}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, whatsapp: event.target.value })
                  }
                  maxLength={25}
                  placeholder={loadingStoreSettings ? "Cargando..." : "5491112345678"}
                />
              </Field>
              <Field label="Instagram">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.instagram}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, instagram: event.target.value })
                  }
                  maxLength={100}
                  placeholder={loadingStoreSettings ? "Cargando..." : "@usuario"}
                />
              </Field>
            </div>
            <Button
              type="button"
              disabled={loadingStoreSettings || savingStoreProfile || !currentStoreCode}
              onClick={() => void saveStoreProfile()}
              className="mt-5 bg-gold text-primary-foreground hover:bg-gold-soft"
            >
              {storeProfileOperation === "save" ? "Guardando…" : "Guardar información"}
            </Button>
          </section>

          <section className="rounded-3xl border border-gold/30 bg-card p-6">
            <div className="mb-5">
              <p className="text-xs uppercase tracking-widest text-gold">Transferencia bancaria</p>
              <h2 className="mt-1 font-display text-2xl font-semibold">Datos bancarios</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Información bancaria para recibir transferencias bancarias.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Titular de la cuenta (obligatorio)">
                <Input
                  required
                  disabled={loadingStoreSettings}
                  value={storeSettings.transferHolder}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, transferHolder: event.target.value })
                  }
                  maxLength={200}
                  placeholder={loadingStoreSettings ? "Cargando..." : ""}
                />
              </Field>
              <Field label="Banco (opcional)">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.transferBank}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, transferBank: event.target.value })
                  }
                  maxLength={200}
                  placeholder={loadingStoreSettings ? "Cargando..." : ""}
                />
              </Field>
              <Field label="CBU (completá CBU o alias)">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.transferCbu}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, transferCbu: event.target.value })
                  }
                  maxLength={200}
                  placeholder={loadingStoreSettings ? "Cargando..." : ""}
                />
              </Field>
              <Field label="Alias (completá CBU o alias)">
                <Input
                  disabled={loadingStoreSettings}
                  value={storeSettings.transferAlias}
                  onChange={(event) =>
                    setStoreSettings({ ...storeSettings, transferAlias: event.target.value })
                  }
                  maxLength={200}
                  placeholder={loadingStoreSettings ? "Cargando..." : ""}
                />
              </Field>
            </div>
            <Button
              type="button"
              disabled={loadingStoreSettings || savingSettings || !currentStoreCode}
              onClick={() => void saveSettings()}
              className="mt-5 bg-gold text-primary-foreground hover:bg-gold-soft"
            >
              {savingSettings ? "Guardando…" : "Guardar datos"}
            </Button>
          </section>

          <section className="rounded-3xl border border-gold/30 bg-card p-6">
            <div className="mb-5">
              <p className="text-xs uppercase tracking-widest text-gold">Cancelaciones</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-foreground">
                Políticas de devolución
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Estas políticas se muestran antes de confirmar la reserva para que el cliente este
                avisado.
              </p>
            </div>
            <div className="grid gap-4">
              <div className="grid gap-4" role="radiogroup" aria-label="Política de devolución">
                <label className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-sm">
                  <input
                    type="radio"
                    name="refund-policy"
                    checked={storeSettings.noRefunds}
                    disabled={loadingStoreSettings || savingCancellationPolicy}
                    onChange={() =>
                      setStoreSettings((current) => ({
                        ...current,
                        noRefunds: true,
                        allowRefunds: false,
                      }))
                    }
                    className="mt-1 accent-gold"
                  />
                  <span>
                    <span className="font-medium text-foreground">
                      No se aceptan devoluciones de pagos
                    </span>
                    <span className="mt-1 block text-muted-foreground">
                      Si está seleccionada, el cliente no verá la opción para solicitar una
                      devolución. Los turnos cancelados se podrán borrar según las reglas generales,
                      salvo que haya un importe de devolución pendiente.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-sm">
                  <input
                    type="radio"
                    name="refund-policy"
                    checked={!storeSettings.noRefunds && storeSettings.allowRefunds}
                    disabled={loadingStoreSettings || savingCancellationPolicy}
                    onChange={() =>
                      setStoreSettings((current) => ({
                        ...current,
                        noRefunds: false,
                        allowRefunds: true,
                      }))
                    }
                    className="mt-1 accent-gold"
                  />
                  <span>
                    <span className="font-medium text-foreground">
                      Permitir devolución total o parcial
                    </span>
                    <span className="mt-1 block text-muted-foreground">
                      El porcentaje se calcula sobre el importe pagado. 100% devuelve todo; un valor
                      menor devuelve solo ese porcentaje.
                    </span>
                  </span>
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Porcentaje a devolver (0–100%)">
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    disabled={
                      loadingStoreSettings ||
                      savingCancellationPolicy ||
                      !storeSettings.allowRefunds
                    }
                    value={storeSettings.refundPercent}
                    onChange={(event) =>
                      setStoreSettings({
                        ...storeSettings,
                        refundPercent: Math.min(100, Math.max(0, Number(event.target.value))),
                      })
                    }
                  />
                </Field>
                <Field label="Anticipación mínima para cancelar o solicitar devolución (minutos)">
                  <Input
                    type="number"
                    min="0"
                    max="10080"
                    step="1"
                    disabled={
                      loadingStoreSettings ||
                      savingCancellationPolicy ||
                      !storeSettings.allowRefunds ||
                      storeSettings.noRefunds
                    }
                    value={storeSettings.cancellationWindowMinutes}
                    onChange={(event) =>
                      setStoreSettings({
                        ...storeSettings,
                        cancellationWindowMinutes: Math.min(
                          10080,
                          Math.max(0, Number(event.target.value)),
                        ),
                      })
                    }
                  />
                </Field>
              </div>
            </div>
            <Button
              type="button"
              disabled={loadingStoreSettings || savingCancellationPolicy || !currentStoreCode}
              onClick={() => void saveCancellationPolicy()}
              className="mt-5 bg-gold text-primary-foreground hover:bg-gold-soft"
            >
              {savingCancellationPolicy ? "Guardando…" : "Guardar política de devolución"}
            </Button>
          </section>

          <section className="rounded-3xl border border-gold/30 bg-card p-6">
            <div className="mb-5">
              <p className="text-xs uppercase tracking-widest text-gold">Mercado Pago</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-foreground">
                Recibir pagos
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Configurá las credenciales de producción de Mercado Pago para cobrar los turnos de
                esta sucursal.
              </p>
            </div>
            <div className="grid gap-4">
              <Field label="Public Key">
                <Input
                  type="password"
                  disabled={
                    loadingMercadoPagoCredentials ||
                    savingMercadoPagoCredentials ||
                    !currentStoreCode
                  }
                  value={mercadoPagoPublicKey}
                  onChange={(event) => setMercadoPagoPublicKey(event.target.value)}
                  maxLength={500}
                  autoComplete="new-password"
                  placeholder={
                    loadingMercadoPagoCredentials
                      ? "Cargando…"
                      : mercadoPagoPublicKeyConfigured
                        ? "Public Key guardada; completá solo para reemplazarla"
                        : "APP_USR-..."
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Configuración → Integraciones → Tus Integraciones → Credenciales de producción →
                  Crear aplicación → Escribir nombre → Pagos Online → Con un desarrollo propio → URL
                  de la tienda → Checkout Pro → API de Orders → Confirmar → Activar credenciales →
                  Industria (Otros) → Sitio Web (Esta web) → Activar Credenciales → Public Key
                </p>
                {mercadoPagoPublicKeyConfigured && (
                  <p className="mt-1 text-xs text-emerald-400">
                    Hay una Public Key guardada para esta sucursal. Por seguridad, no se vuelve a
                    mostrar.
                  </p>
                )}
              </Field>
              <Field label="Token">
                <Input
                  type="password"
                  disabled={
                    loadingMercadoPagoCredentials ||
                    savingMercadoPagoCredentials ||
                    !currentStoreCode
                  }
                  value={mercadoPagoAccessToken}
                  onChange={(event) => setMercadoPagoAccessToken(event.target.value)}
                  maxLength={10000}
                  autoComplete="new-password"
                  placeholder={
                    loadingMercadoPagoCredentials
                      ? "Cargando…"
                      : mercadoPagoAccessTokenConfigured
                        ? "Token guardado; completá solo para reemplazarlo"
                        : "APP_USR-..."
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Configuración → Integraciones → Tus Integraciones → Credenciales de producción →
                  Crear aplicación → Escribir nombre → Pagos Online → Con un desarrollo propio → URL
                  de la tienda → Checkout Pro → API de Orders → Confirmar → Activar credenciales →
                  Industria (Otros) → Sitio Web (Esta web) → Activar Credenciales → Access Token
                </p>
                {mercadoPagoAccessTokenConfigured && (
                  <p className="mt-1 text-xs text-emerald-400">
                    Hay un Access Token guardado y protegido para esta sucursal.
                  </p>
                )}
              </Field>
            </div>
            <Button
              type="button"
              disabled={
                loadingMercadoPagoCredentials || savingMercadoPagoCredentials || !currentStoreCode
              }
              onClick={() => void saveMercadoPagoCredentials()}
              className="mt-5 bg-gold text-primary-foreground hover:bg-gold-soft"
            >
              {savingMercadoPagoCredentials ? "Guardando…" : "Guardar credenciales"}
            </Button>
          </section>

          <section className="rounded-3xl border border-gold/30 bg-card p-6">
            <div className="mb-5">
              <p className="text-xs uppercase tracking-widest text-gold">Precios y promociones</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-foreground">
                Descuentos y ajustes
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Configurá cupones y diferencias porcentuales según el método de pago. Los ajustes se
                aplican primero al precio de cada servicio; después se descuenta el cupón del
                subtotal ajustado.
              </p>
            </div>

            <div className="space-y-4 rounded-2xl border border-border bg-background/50 p-4">
              <div>
                <h3 className="font-semibold">Cupones de descuento</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  El cliente ingresa el código al reservar. El descuento puede ser un porcentaje o
                  un monto fijo y no supera el subtotal.
                </p>
              </div>
              <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,auto)_minmax(8rem,auto)_auto]">
                <Field label="Código del cupón">
                  <Input
                    value={newCouponCode}
                    onChange={(event) =>
                      setNewCouponCode(event.target.value.toLocaleUpperCase("es-AR"))
                    }
                    maxLength={32}
                    placeholder="EJ: BIENVENIDA"
                    disabled={loadingStoreSettings || savingPricingSettings || !currentStoreCode}
                  />
                </Field>
                <Field label="Tipo de descuento">
                  <select
                    value={newCouponType}
                    onChange={(event) =>
                      setNewCouponType(event.target.value as StoreDiscountCoupon["discountType"])
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                    disabled={loadingStoreSettings || savingPricingSettings || !currentStoreCode}
                  >
                    <option value="percent">Porcentaje</option>
                    <option value="fixed">Monto fijo ($)</option>
                  </select>
                </Field>
                <Field label={newCouponType === "percent" ? "Porcentaje (1–100%)" : "Monto ($)"}>
                  <Input
                    type="number"
                    min="1"
                    max={newCouponType === "percent" ? 100 : 100000000}
                    step="1"
                    value={newCouponValue}
                    onChange={(event) => setNewCouponValue(Number(event.target.value))}
                    disabled={loadingStoreSettings || savingPricingSettings || !currentStoreCode}
                  />
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={
                    loadingStoreSettings ||
                    savingPricingSettings ||
                    !currentStoreCode ||
                    storeSettings.discountCoupons.length >= 50
                  }
                  onClick={() => void addDiscountCoupon()}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  {couponOperation?.action === "add" ? "Agregando…" : "Agregar cupón"}
                </Button>
              </div>
              {storeSettings.discountCoupons.length > 0 ? (
                <div className="space-y-2">
                  {storeSettings.discountCoupons.map((coupon, index) => (
                    <div
                      key={coupon.code}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3"
                    >
                      <div>
                        <p className="font-mono font-semibold text-gold">{coupon.code}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs text-muted-foreground">
                            {coupon.discountType === "percent"
                              ? `${coupon.discountValue}% de descuento`
                              : `$${coupon.discountValue.toLocaleString("es-AR")} de descuento`}
                          </p>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              coupon.active
                                ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                                : "border-muted-foreground/30 bg-muted/30 text-muted-foreground"
                            }`}
                          >
                            {coupon.active ? "Activo" : "Inactivo"}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            savingPricingSettings ||
                            loadingStoreSettings ||
                            couponOperation !== null
                          }
                          onClick={() => toggleDiscountCoupon(index)}
                        >
                          {couponOperation?.code === coupon.code &&
                          couponOperation.action === "deactivate"
                            ? "Desactivando…"
                            : couponOperation?.code === coupon.code &&
                                couponOperation.action === "activate"
                              ? "Activando…"
                              : coupon.active
                                ? "Desactivar"
                                : "Activar"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={
                            savingPricingSettings ||
                            loadingStoreSettings ||
                            couponOperation !== null
                          }
                          onClick={() => deleteDiscountCoupon(index)}
                        >
                          {couponOperation?.code === coupon.code &&
                          couponOperation.action === "delete"
                            ? "Eliminando…"
                            : "Eliminar"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Todavía no hay cupones configurados.
                </p>
              )}
            </div>

            <div className="mt-5 space-y-4 rounded-2xl border border-border bg-background/50 p-4">
              <div>
                <h3 className="font-semibold">Ajuste por método de pago</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Podés sumar un recargo o aplicar un descuento porcentual. “Sin ajuste” mantiene el
                  precio publicado.
                </p>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                {(
                  [
                    ["efectivo", "Efectivo"],
                    ["transferencia", "Transferencia bancaria"],
                    ["tarjeta o mercado pago", "Tarjeta / Mercado Pago"],
                  ] as const
                ).map(([method, label]) => {
                  const adjustment = storeSettings.paymentPriceAdjustments[method] ?? {
                    mode: "none",
                    percent: 0,
                  };
                  return (
                    <div
                      key={method}
                      className="space-y-3 rounded-xl border border-border bg-card p-3"
                    >
                      <h4 className="font-medium">{label}</h4>
                      <Field label="Acción">
                        <select
                          value={adjustment.mode}
                          onChange={(event) => {
                            const mode = event.target.value as PaymentPriceAdjustment["mode"];
                            updatePaymentAdjustment(method, {
                              mode,
                              ...(mode === "none" ? { percent: 0 } : {}),
                            });
                          }}
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                          disabled={
                            loadingStoreSettings || savingPricingSettings || !currentStoreCode
                          }
                        >
                          <option value="none">Sin ajuste</option>
                          <option value="discount">Descuento</option>
                          <option value="surcharge">Recargo</option>
                        </select>
                      </Field>
                      <Field label="Porcentaje (1–100%)">
                        <Input
                          type="number"
                          min="1"
                          max="100"
                          step="1"
                          value={adjustment.percent || ""}
                          onChange={(event) =>
                            updatePaymentAdjustment(method, {
                              percent: Math.min(100, Math.max(0, Number(event.target.value))),
                            })
                          }
                          disabled={
                            loadingStoreSettings ||
                            savingPricingSettings ||
                            !currentStoreCode ||
                            adjustment.mode === "none"
                          }
                        />
                      </Field>
                    </div>
                  );
                })}
              </div>
            </div>
            <Button
              type="button"
              disabled={loadingStoreSettings || savingPricingSettings || !currentStoreCode}
              onClick={() => void savePricingSettings()}
              className="mt-5 bg-gold text-primary-foreground hover:bg-gold-soft"
            >
              {savingPricingSettings ? "Guardando…" : "Guardar descuentos y ajustes"}
            </Button>
          </section>

          <Dialog open={showForm} onOpenChange={setShowForm}>
            <DialogContent
              className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                professionalDialogTitleRef.current?.focus();
              }}
              onCloseAutoFocus={() => {
                setEditingId(null);
                setForm(defaultFormState);
              }}
            >
              <DialogHeader className="mb-2">
                <div>
                  <DialogTitle
                    ref={professionalDialogTitleRef}
                    tabIndex={-1}
                    className="font-display text-2xl font-semibold"
                  >
                    {editingId ? "Editar profesional" : "Agregar profesional"}
                  </DialogTitle>
                </div>
                <DialogDescription>
                  Completá los datos y configurá sus horarios y servicios.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Nombre del profesional">
                    <Input
                      value={form.name ?? ""}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Nombre completo"
                    />
                  </Field>
                  <Field label="Rubro">
                    <Input
                      value={form.specialty ?? ""}
                      onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                      placeholder="Especialidad o rubro"
                    />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Fechas disponibles">
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => openScheduleDialog("weekly")}
                      >
                        Horarios
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => openScheduleDialog("exceptions")}
                      >
                        Excepciones
                      </Button>
                    </div>
                  </Field>
                  <Field label="Servicios">
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={openNewServiceDialog}
                        className="px-2 text-xs sm:text-sm"
                      >
                        Agregar servicio
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setServicesListOpen(true)}
                        className="px-2 text-xs sm:text-sm"
                      >
                        Ver servicios ({(form.services ?? []).length})
                      </Button>
                    </div>
                  </Field>
                </div>
                <div className="flex w-full flex-col gap-2 pt-2 sm:flex-row">
                  <div className="flex w-full items-center gap-3 sm:contents">
                    <Button
                      variant="outline"
                      disabled={savingProfessional || Boolean(deletingProfessionalId)}
                      onClick={() => setShowForm(false)}
                      className="min-w-0 flex-1 px-2 text-xs sm:order-2 sm:text-sm"
                    >
                      Cancelar
                    </Button>
                    <Button
                      disabled={
                        savingProfessional ||
                        Boolean(deletingProfessionalId) ||
                        !canSaveProfessional
                      }
                      onClick={() => void saveProfessional()}
                      className="min-w-0 flex-1 bg-gold px-2 text-xs text-primary-foreground hover:bg-gold-soft sm:order-3 sm:text-sm"
                    >
                      {savingProfessional ? "Guardando…" : "Guardar profesional"}
                    </Button>
                  </div>
                  {editingId &&
                    (selectedProfessional?.isTest ? (
                      <Button
                        variant="outline"
                        disabled
                        className="w-full px-2 text-xs opacity-50 text-muted-foreground sm:order-1 sm:flex-1 sm:text-sm"
                      >
                        Profesional de prueba
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        disabled={Boolean(deletingProfessionalId) || savingProfessional}
                        className="w-full border-red-500/30 px-2 text-xs text-red-300 hover:bg-red-500/10 hover:text-red-300 sm:order-1 sm:flex-1 sm:text-sm"
                        onClick={() => requestDeleteProfessional(editingId)}
                      >
                        {deletingProfessionalId === editingId
                          ? "Eliminando..."
                          : "Eliminar profesional"}
                      </Button>
                    ))}
                </div>
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={serviceDialogOpen} onOpenChange={handleServiceDialogChange}>
            <DialogContent
              className="sm:max-w-lg"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <DialogHeader>
                <DialogTitle>
                  {editingServiceId ? "Modificar servicio" : "Agregar servicio"}
                </DialogTitle>
              </DialogHeader>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nombre">
                  <Input
                    value={serviceDraft.name}
                    onChange={(event) =>
                      setServiceDraft({ ...serviceDraft, name: event.target.value })
                    }
                    placeholder="Corte clásico"
                  />
                </Field>
                <Field label="Precio ($)">
                  <Input
                    type="number"
                    min="1"
                    value={serviceDraft.price || ""}
                    onChange={(event) =>
                      setServiceDraft({ ...serviceDraft, price: Number(event.target.value) })
                    }
                    placeholder="8000"
                  />
                </Field>
                <ServiceDurationFields
                  key={serviceDraft.id}
                  id={serviceDraft.id}
                  duration={serviceDraft.duration}
                  isFullDay={serviceDraft.isFullDay ?? false}
                  usesRanges={serviceDraft.usesRanges ?? false}
                  className="sm:col-span-2"
                  onDurationChange={(duration) => setServiceDraft({ ...serviceDraft, duration })}
                  onFullDayChange={(isFullDay) => setServiceDraft({ ...serviceDraft, isFullDay })}
                />
                <ServiceRangesSelector
                  id={serviceDraft.id}
                  checked={serviceDraft.usesRanges ?? false}
                  weeklyRanges={serviceDraft.weeklyRanges ?? []}
                  dateRanges={serviceDraft.dateRanges ?? []}
                  professional={form}
                  className="sm:col-span-2"
                  onCheckedChange={(usesRanges) =>
                    setServiceDraft({
                      ...serviceDraft,
                      usesRanges,
                      ...(usesRanges
                        ? {}
                        : { weeklyRanges: [], dateRanges: [], ranges: undefined }),
                    })
                  }
                  onRangesChange={(weeklyRanges, dateRanges) =>
                    setServiceDraft({ ...serviceDraft, weeklyRanges, dateRanges })
                  }
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingService}
                  onClick={() => handleServiceDialogChange(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={savingService}
                  onClick={() => void saveServiceDraft()}
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                >
                  {savingService
                    ? editingServiceId
                      ? "Guardando…"
                      : "Agregando…"
                    : editingServiceId
                      ? "Guardar cambios"
                      : "Agregar servicio"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={servicesListOpen} onOpenChange={setServicesListOpen}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>Servicios</DialogTitle>
                <DialogDescription>
                  Listado de servicios de este profesional. Podés modificar o eliminar cada uno.
                </DialogDescription>
              </DialogHeader>
              {(form.services ?? []).length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {(form.services ?? []).map((service) => (
                    <div
                      key={service.id}
                      className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border bg-muted p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{service.name}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {getProfessionalServiceAvailabilityLabel(service)} · $
                          {service.price.toLocaleString("es-AR")}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void removeService(service.id)}
                          className="border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 hover:text-red-200"
                        >
                          Eliminar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => openEditServiceDialog(service)}
                          className="bg-gold text-primary-foreground hover:bg-gold-soft"
                        >
                          Modificar
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setServicesListOpen(false)}>
                  Cerrar
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={viewDialogOpen} onOpenChange={setViewDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {viewMode === "schedule" ? "Fechas y horarios" : "Servicios"}
                </DialogTitle>
                <DialogDescription>
                  {viewMode === "schedule"
                    ? "Revisá las fechas y horarios guardados para este profesional."
                    : "Revisá los servicios que ofrece este profesional."}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div />
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (viewMode === "schedule") {
                        addScheduleDate();
                      } else {
                        addServiceRow();
                      }
                      setViewDialogOpen(false);
                      openDetailDialog(viewMode);
                    }}
                    className="h-9"
                  >
                    <Plus className="mr-2 h-4 w-4" /> Agregar
                  </Button>
                </div>
                {viewMode === "schedule" ? (
                  (form.scheduleDates ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No hay fechas guardadas todavía.
                    </p>
                  ) : (
                    (form.scheduleDates ?? []).map((entry, index) => (
                      <div
                        key={`${entry.date}-${index}`}
                        className="rounded-2xl border border-border bg-muted p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-medium">Fecha {index + 1}</div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => removeScheduleDate(index)}
                            className="text-red-300 hover:bg-red-500/10 hover:text-red-300"
                          >
                            Eliminar
                          </Button>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div>
                            <p className="text-xs uppercase tracking-widest text-muted-foreground">
                              Fecha
                            </p>
                            <p>{entry.date || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs uppercase tracking-widest text-muted-foreground">
                              Desde
                            </p>
                            <p>{entry.start || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs uppercase tracking-widest text-muted-foreground">
                              Hasta
                            </p>
                            <p>{entry.end || "-"}</p>
                          </div>
                        </div>
                      </div>
                    ))
                  )
                ) : (
                  (form.services ?? []).length > 0 &&
                  (form.services ?? []).map((service, index) => (
                    <div key={service.id} className="rounded-2xl border border-border bg-muted p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-medium">{service.name || "Sin nombre"}</div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeServiceRow(index)}
                          className="text-red-300 hover:bg-red-500/10 hover:text-red-300"
                        >
                          Eliminar
                        </Button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <div>
                          <p className="text-xs uppercase tracking-widest text-muted-foreground">
                            Duración
                          </p>
                          <p>{getProfessionalServiceAvailabilityLabel(service)}</p>
                        </div>
                        <div>
                          <p className="text-xs uppercase tracking-widest text-muted-foreground">
                            Precio
                          </p>
                          <p>${service.price}</p>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <DialogFooter>
                <Button
                  onClick={() => {
                    setViewDialogOpen(false);
                    openDetailDialog(viewMode);
                  }}
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                >
                  Modificar
                </Button>
                <Button variant="outline" onClick={() => setViewDialogOpen(false)}>
                  Cerrar
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={detailDialogOpen} onOpenChange={closeDetailDialog}>
            <DialogContent
              className={
                viewMode === "schedule"
                  ? schedulePanel === "exceptions"
                    ? "w-[calc(100vw-2rem)] max-h-[calc(100dvh-1rem)] overflow-hidden gap-2 p-4 sm:max-w-lg"
                    : "gold-scrollbar mobile-dialog-scrollbar-hidden w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] overflow-x-hidden overflow-y-auto [&>button:last-child]:hidden sm:max-w-lg"
                  : "max-h-[90vh] overflow-y-auto"
              }
            >
              {(viewMode !== "schedule" || schedulePanel !== "weekly") && (
                <DialogHeader>
                  <DialogTitle>
                    {viewMode === "schedule" ? "Excepciones" : "Editar servicios"}
                  </DialogTitle>
                  <DialogDescription
                    className={
                      viewMode === "schedule" && schedulePanel === "exceptions"
                        ? "whitespace-nowrap text-xs sm:text-sm"
                        : undefined
                    }
                  >
                    {viewMode === "schedule"
                      ? "Elegí fechas para cambiar el horario o marcar el día como cerrado."
                      : "Modificá la lista de servicios disponibles para el profesional."}
                  </DialogDescription>
                </DialogHeader>
              )}
              <div
                className={
                  viewMode === "schedule" && schedulePanel === "exceptions"
                    ? "space-y-2"
                    : "space-y-4 py-2"
                }
              >
                {viewMode === "schedule" ? (
                  <div className="min-w-0 space-y-6">
                    {schedulePanel === "weekly" && (
                      <section>
                        <div className="flex items-start justify-between gap-4 pr-1">
                          <div>
                            <h3 className="font-display text-2xl font-semibold">Horarios</h3>
                            <p className="mt-1 text-sm text-muted-foreground">
                              Configurá el horario semanal del profesional.
                            </p>
                          </div>
                          <DialogClose
                            aria-label="Cerrar horarios"
                            className="shrink-0 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring"
                          >
                            <X className="h-4 w-4" />
                            <span className="sr-only">Cerrar</span>
                          </DialogClose>
                        </div>
                        <div className="mt-4 space-y-3">
                          {WEEKDAYS.map((day) => {
                            const schedule = weeklyScheduleDraft?.find(
                              (entry) => entry.dayOfWeek === day.id,
                            );
                            const isClosed = schedule?.closed ?? true;
                            return (
                              <div
                                key={day.id}
                                className="grid min-w-0 gap-3 rounded-xl border border-border p-3 sm:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] sm:items-end"
                              >
                                <div className="flex flex-col items-center gap-1 text-center sm:items-start sm:justify-start sm:pt-0.5 sm:text-left">
                                  <span className="block font-medium">{day.label}</span>
                                  <label className="flex items-center justify-center gap-2 text-sm leading-5 text-muted-foreground sm:mt-0.5">
                                    <input
                                      className="m-0"
                                      type="checkbox"
                                      checked={!isClosed}
                                      onChange={(event) =>
                                        setWeeklyDay(day.id, { closed: !event.target.checked })
                                      }
                                    />
                                    Abierto
                                  </label>
                                </div>
                                <Field label="Desde">
                                  <ResponsiveTimePicker
                                    disabled={isClosed}
                                    value={schedule?.start ?? "09:00"}
                                    onChange={(start) => setWeeklyDay(day.id, { start })}
                                  />
                                </Field>
                                <Field label="Hasta">
                                  <ResponsiveTimePicker
                                    disabled={isClosed}
                                    value={schedule?.end ?? "18:00"}
                                    onChange={(end) => setWeeklyDay(day.id, { end })}
                                  />
                                </Field>
                                <div className="flex items-center justify-between gap-3 sm:col-span-3">
                                  <label
                                    htmlFor={`capacity-${day.id}`}
                                    className="text-sm text-muted-foreground"
                                  >
                                    Turnos simultáneos por horario
                                  </label>
                                  <Input
                                    id={`capacity-${day.id}`}
                                    type="number"
                                    min={1}
                                    max={20}
                                    step={1}
                                    className="w-20"
                                    disabled={isClosed}
                                    value={schedule?.capacity ?? 1}
                                    onChange={(event) =>
                                      setWeeklyDay(day.id, { capacity: Number(event.target.value) })
                                    }
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                    {schedulePanel === "exceptions" && (
                      <section className="mx-auto w-fit max-w-full">
                        <Calendar
                          mode="single"
                          locale={es}
                          selected={undefined}
                          onSelect={(date) => {
                            if (date) openScheduleDate(date);
                          }}
                          disabled={{ before: startOfToday() }}
                          modifiers={{ closedDay: isDateClosed, customHours: isDateCustomSchedule }}
                          modifiersClassNames={{
                            closedDay: "rounded-md bg-muted text-muted-foreground opacity-80",
                            customHours: "rounded-md bg-gold text-primary-foreground font-semibold",
                          }}
                          className="p-2 [--cell-size:1.75rem]"
                          classNames={{ week: "mt-1 flex w-full" }}
                        />
                        <div className="mt-1 flex flex-wrap items-center justify-start gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="h-2 w-2 rounded-full bg-muted-foreground" /> Día cerrado
                          <span className="ml-4 h-2 w-2 rounded-full bg-gold" /> Horario distinto
                        </div>
                      </section>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {(form.services ?? []).map((service, index) => (
                      <div
                        key={service.id}
                        className="rounded-2xl border border-border bg-muted p-4"
                      >
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div className="text-sm font-semibold">Servicio {index + 1}</div>
                          <Button
                            variant="ghost"
                            onClick={() => removeServiceRow(index)}
                            className="text-red-300 hover:bg-red-500/10 hover:text-red-300"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Nombre">
                            <Input
                              value={service.name}
                              onChange={(e) => updateService(index, { name: e.target.value })}
                              placeholder="Corte clásico"
                            />
                          </Field>
                          <Field label="Precio">
                            <Input
                              type="number"
                              value={service.price}
                              onChange={(e) =>
                                updateService(index, { price: Number(e.target.value) })
                              }
                              placeholder="8000"
                            />
                          </Field>
                          <ServiceDurationFields
                            key={service.id}
                            id={service.id}
                            duration={service.duration}
                            isFullDay={service.isFullDay ?? false}
                            usesRanges={service.usesRanges ?? false}
                            className="sm:col-span-2"
                            onDurationChange={(duration) => updateService(index, { duration })}
                            onFullDayChange={(isFullDay) => updateService(index, { isFullDay })}
                          />
                          <ServiceRangesSelector
                            id={service.id}
                            checked={
                              service.usesRanges ??
                              Boolean(
                                service.ranges?.length ||
                                service.weeklyRanges?.length ||
                                service.dateRanges?.length,
                              )
                            }
                            weeklyRanges={service.weeklyRanges ?? []}
                            dateRanges={service.dateRanges ?? []}
                            professional={form}
                            className="sm:col-span-2"
                            onCheckedChange={(usesRanges) =>
                              updateService(index, {
                                usesRanges,
                                ...(usesRanges
                                  ? {}
                                  : { weeklyRanges: [], dateRanges: [], ranges: undefined }),
                              })
                            }
                            onRangesChange={(weeklyRanges, dateRanges) =>
                              updateService(index, { weeklyRanges, dateRanges })
                            }
                          />
                        </div>
                      </div>
                    ))}
                    <Button
                      variant="outline"
                      onClick={addServiceRow}
                      className="h-9 px-3 text-sm w-full"
                    >
                      Agregar servicio
                    </Button>
                  </div>
                )}
              </div>
              <DialogFooter>
                {viewMode === "schedule" && schedulePanel === "weekly" ? (
                  <>
                    <Button
                      disabled={savingWeeklySchedule}
                      onClick={() => void saveWeeklySchedule()}
                      className="bg-gold text-primary-foreground hover:bg-gold-soft"
                    >
                      {savingWeeklySchedule ? "Guardando…" : "Guardar"}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={savingWeeklySchedule}
                      onClick={() => closeDetailDialog(false)}
                    >
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <Button variant="outline" onClick={() => setDetailDialogOpen(false)}>
                    Cerrar
                  </Button>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={scheduleDateDialogOpen} onOpenChange={handleScheduleDateDialogChange}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {activeScheduleDate
                    ? format(activeScheduleDate, "EEEE d 'de' MMMM", { locale: es })
                    : "Horario de la fecha"}
                </DialogTitle>
                <DialogDescription>
                  Configurá una excepción para este día. Si no cambiás nada, se usa el horario
                  semanal.
                </DialogDescription>
              </DialogHeader>
              <label className="flex items-center gap-3 rounded-xl border border-border p-3">
                <input
                  type="checkbox"
                  checked={scheduleDateClosed}
                  onChange={(event) => setScheduleDateClosed(event.target.checked)}
                />
                <span className="font-medium">Este día estará cerrado</span>
              </label>
              {!scheduleDateClosed && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Desde">
                    <ResponsiveTimePicker
                      value={scheduleDateStart}
                      onChange={setScheduleDateStart}
                    />
                  </Field>
                  <Field label="Hasta">
                    <ResponsiveTimePicker value={scheduleDateEnd} onChange={setScheduleDateEnd} />
                  </Field>
                  <div className="col-span-2 flex items-center justify-between gap-3">
                    <label
                      htmlFor="schedule-date-capacity"
                      className="text-sm text-muted-foreground"
                    >
                      Turnos simultáneos por horario
                    </label>
                    <Input
                      id="schedule-date-capacity"
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      className="w-20"
                      value={scheduleDateCapacity}
                      onChange={(event) => setScheduleDateCapacity(Number(event.target.value))}
                    />
                  </div>
                </div>
              )}
              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={savingScheduleDate}
                  onClick={() => handleScheduleDateDialogChange(false)}
                >
                  Cancelar
                </Button>
                <Button
                  disabled={savingScheduleDate}
                  onClick={() => void saveScheduleDate()}
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                >
                  {savingScheduleDate ? "Guardando…" : "Guardar"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Dialog
            open={Boolean(imageEditor)}
            onOpenChange={(open) => {
              if (!open) closeImageEditor();
            }}
          >
            <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>
                  Ajustar {imageEditor?.kind === "cover" ? "portada" : "logo de la sucursal"}
                </DialogTitle>
                <DialogDescription>
                  Arrastrá la imagen para acomodarla. Usá el zoom para ajustar el encuadre.
                </DialogDescription>
              </DialogHeader>
              {imageEditor && (
                <>
                  <div
                    ref={imageEditorFrameRef}
                    className={`relative mx-auto w-full touch-none overflow-hidden border border-gold/40 bg-black ${imageEditor.kind === "cover" ? "aspect-240/43 rounded-xl" : "aspect-square max-w-sm rounded-full"}`}
                    onPointerDown={handleImagePointerDown}
                    onPointerMove={handleImagePointerMove}
                    onPointerUp={handleImagePointerUp}
                    onPointerCancel={handleImagePointerUp}
                    aria-label="Arrastrá para acomodar la imagen"
                  >
                    <img
                      ref={imageEditorImageRef}
                      src={imageEditor.previewUrl}
                      alt="Vista previa del encuadre"
                      draggable={false}
                      onLoad={(event) => {
                        const { naturalWidth, naturalHeight } = event.currentTarget;
                        setImageEditor((current) =>
                          current ? { ...current, naturalWidth, naturalHeight } : current,
                        );
                      }}
                      className="pointer-events-none absolute max-w-none select-none"
                      style={{
                        width: `${editorWidthPercent}%`,
                        height: `${editorHeightPercent}%`,
                        left: `${editorLeftPercent}%`,
                        top: `${editorTopPercent}%`,
                      }}
                    />
                  </div>
                  <label className="grid gap-2 text-sm">
                    <span className="flex justify-between text-muted-foreground">
                      <span>Zoom</span>
                      <span>{Math.round(imageEditor.zoom * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min="1"
                      max="3"
                      step="0.01"
                      value={imageEditor.zoom}
                      onChange={(event) =>
                        setImageEditor((current) =>
                          current ? { ...current, zoom: Number(event.target.value) } : current,
                        )
                      }
                      className="w-full accent-gold"
                      aria-label="Zoom de la imagen"
                    />
                  </label>
                </>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={movingImage}
                  onClick={closeImageEditor}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                  disabled={!imageEditor || movingImage}
                  onClick={() => void saveImageEditorPosition()}
                >
                  {movingImage ? "Guardando…" : "Guardar"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Dialog open={storeQrDialogOpen} onOpenChange={setStoreQrDialogOpen}>
            <DialogContent className="sm:max-w-sm">
              <DialogHeader>
                <DialogTitle>QR para {currentStoreName}</DialogTitle>
                <DialogDescription>
                  Escaneá este código para abrir el enlace público de la sucursal y reservar un
                  turno.
                </DialogDescription>
              </DialogHeader>
              <div className="flex justify-center rounded-xl bg-white p-4">
                <QRCodeCanvas
                  ref={storeQrCanvasRef}
                  value={storeBookingUrl}
                  size={256}
                  level="H"
                  includeMargin
                  title={`Código QR de ${currentStoreName}`}
                />
              </div>
              <p className="break-all text-center text-xs text-muted-foreground">
                {storeBookingUrl}
              </p>
              <DialogFooter>
                <Button
                  type="button"
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                  onClick={downloadStoreQrCode}
                >
                  Descargar QR
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </main>
    </div>
  );
}

function ProfessionalsPage() {
  return (
    <div className="min-h-screen bg-gradient-dark">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
        <ProfessionalsManager />
      </main>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label className="text-xs uppercase tracking-widest text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function getTimeInMinutes(time: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function getWindowFromTimes(start: string, end: string) {
  const startMinute = getTimeInMinutes(start);
  const endMinute = getTimeInMinutes(end);
  return startMinute !== null && endMinute !== null && startMinute < endMinute
    ? { start, end, startMinute, endMinute }
    : undefined;
}

function getProfessionalWeekdayWindow(professional: Partial<Professional>, dayOfWeek: number) {
  if (professional.weeklySchedule?.length) {
    const schedule = professional.weeklySchedule.find((entry) => entry.dayOfWeek === dayOfWeek);
    if (!schedule || schedule.closed) return undefined;
    return getWindowFromTimes(schedule.start, schedule.end);
  }
  if (professional.scheduleDates?.length) return undefined;

  const slots = (professional.availableSlots ?? [])
    .filter((slot) => getTimeInMinutes(slot) !== null)
    .sort();
  if (slots.length === 0) return undefined;
  const lastSlot = getTimeInMinutes(slots[slots.length - 1]);
  if (lastSlot === null || lastSlot + 15 > 24 * 60) return undefined;
  const end = `${String(Math.floor((lastSlot + 15) / 60)).padStart(2, "0")}:${String((lastSlot + 15) % 60).padStart(2, "0")}`;
  return getWindowFromTimes(slots[0], end);
}

function getProfessionalDateWindow(professional: Partial<Professional>, date: string) {
  const schedule = professional.scheduleDates?.find((entry) => entry.date === date);
  if (!schedule || schedule.closed) return undefined;
  return getWindowFromTimes(schedule.start, schedule.end);
}

function getServiceRangeDrafts(
  professional: Partial<Professional>,
  weeklyRanges: ProfessionalServiceWeeklyRanges[],
  dateRanges: ProfessionalServiceDateRanges[],
) {
  const nextWeeklyRanges = WEEKDAYS.flatMap((day) => {
    if (!getProfessionalWeekdayWindow(professional, day.id)) return [];
    const current = weeklyRanges.find((entry) => entry.dayOfWeek === day.id);
    return [{ dayOfWeek: day.id, ranges: current?.ranges ?? [] }];
  }).sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const today = format(startOfToday(), "yyyy-MM-dd");
  const currentExceptionDates = new Set(
    (professional.scheduleDates ?? [])
      .filter(
        (schedule) =>
          schedule.date >= today && Boolean(getProfessionalDateWindow(professional, schedule.date)),
      )
      .map((schedule) => schedule.date),
  );
  const nextDateRanges = dateRanges
    .filter((entry) => currentExceptionDates.has(entry.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  return { weeklyRanges: nextWeeklyRanges, dateRanges: nextDateRanges };
}

function rangesFitWindow(
  ranges: ProfessionalServiceTimeRange[],
  window: {
    startMinute: number;
    endMinute: number;
  },
) {
  return ranges.every((range) => {
    const start = getTimeInMinutes(range.start);
    const end = getTimeInMinutes(range.end);
    return start !== null && end !== null && start >= window.startMinute && end <= window.endMinute;
  });
}

function getServiceRangesConfigurationError(
  weeklyRanges: ProfessionalServiceWeeklyRanges[],
  dateRanges: ProfessionalServiceDateRanges[],
  professional: Partial<Professional>,
) {
  if (weeklyRanges.length === 0 && dateRanges.length === 0)
    return "Seleccioná al menos un día o una excepción y configurá dos o más rangos.";

  for (const entry of weeklyRanges) {
    const day = WEEKDAYS.find((item) => item.id === entry.dayOfWeek);
    const window = getProfessionalWeekdayWindow(professional, entry.dayOfWeek);
    if (!window) return `No hay un horario laboral configurado para ${day?.label ?? "ese día"}.`;
    if (entry.ranges.length === 0) continue;
    const rangeError = getProfessionalServiceRangesError(entry.ranges);
    if (rangeError) return `${day?.label ?? "Ese día"}: ${rangeError}`;
    if (!rangesFitWindow(entry.ranges, window))
      return `Los rangos de ${day?.label ?? "ese día"} deben quedar dentro de ${window.start} a ${window.end}.`;
  }

  for (const entry of dateRanges) {
    const window = getProfessionalDateWindow(professional, entry.date);
    if (!window) return `No hay un horario laboral abierto para la excepción ${entry.date}.`;
    if (entry.ranges.length === 0) continue;
    const rangeError = getProfessionalServiceRangesError(entry.ranges);
    if (rangeError) return `${entry.date}: ${rangeError}`;
    if (!rangesFitWindow(entry.ranges, window))
      return `Los rangos de ${entry.date} deben quedar dentro de ${window.start} a ${window.end}.`;
  }

  if (
    !weeklyRanges.some((entry) => entry.ranges.length > 0) &&
    !dateRanges.some((entry) => entry.ranges.length > 0)
  ) {
    return "Configurá al menos dos rangos en un día o excepción. Los días sin rangos quedan como día completo.";
  }

  return null;
}

function minutesAsTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function getNextServiceRange(
  ranges: ProfessionalServiceTimeRange[],
  minTime: string,
  maxTime: string,
): ProfessionalServiceTimeRange | undefined {
  const windowStart = getTimeInMinutes(minTime);
  const windowEnd = getTimeInMinutes(maxTime);
  if (windowStart === null || windowEnd === null || windowStart >= windowEnd) return undefined;

  if (ranges.length === 0) {
    const midpoint = Math.floor((windowStart + windowEnd) / 2 / 15) * 15;
    if (midpoint - windowStart >= 15 && windowEnd - midpoint >= 15)
      return { start: minTime, end: minutesAsTime(midpoint) };
    return undefined;
  }

  const sortedRanges = ranges
    .map((range) => ({
      start: getTimeInMinutes(range.start),
      end: getTimeInMinutes(range.end),
    }))
    .filter(
      (range): range is { start: number; end: number } =>
        range.start !== null && range.end !== null && range.start < range.end,
    )
    .sort((a, b) => a.start - b.start);

  let cursor = windowStart;
  for (const range of sortedRanges) {
    if (range.start - cursor >= 15)
      return { start: minutesAsTime(cursor), end: minutesAsTime(range.start) };
    cursor = Math.max(cursor, range.end);
  }
  if (windowEnd - cursor >= 15)
    return { start: minutesAsTime(cursor), end: minutesAsTime(windowEnd) };
  return undefined;
}

function ServiceRangesSelector({
  id,
  checked,
  weeklyRanges,
  dateRanges,
  professional,
  className,
  onCheckedChange,
  onRangesChange,
}: {
  id: string;
  checked: boolean;
  weeklyRanges: ProfessionalServiceWeeklyRanges[];
  dateRanges: ProfessionalServiceDateRanges[];
  professional: Partial<Professional>;
  className?: string;
  onCheckedChange: (checked: boolean) => void;
  onRangesChange: (
    weeklyRanges: ProfessionalServiceWeeklyRanges[],
    dateRanges: ProfessionalServiceDateRanges[],
  ) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftWeeklyRanges, setDraftWeeklyRanges] = useState(weeklyRanges);
  const [draftDateRanges, setDraftDateRanges] = useState(dateRanges);

  function getRangeDrafts() {
    return getServiceRangeDrafts(professional, weeklyRanges, dateRanges);
  }

  function toggleRanges(enabled: boolean) {
    onCheckedChange(enabled);
    if (enabled) {
      const next = getRangeDrafts();
      setDraftWeeklyRanges(next.weeklyRanges);
      setDraftDateRanges(next.dateRanges);
      setOpen(true);
    } else {
      setOpen(false);
    }
  }

  function openRangeDialog() {
    const next = getRangeDrafts();
    setDraftWeeklyRanges(next.weeklyRanges);
    setDraftDateRanges(next.dateRanges);
    setOpen(true);
  }

  function saveRanges() {
    const error = getServiceRangesConfigurationError(
      draftWeeklyRanges,
      draftDateRanges,
      professional,
    );
    if (error) {
      toast.error(error);
      return;
    }

    onRangesChange(draftWeeklyRanges, draftDateRanges);
    setOpen(false);
  }

  return (
    <div className={`flex min-w-0 items-center justify-between gap-3 ${className ?? ""}`}>
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-uses-ranges`}
          checked={checked}
          onCheckedChange={(value) => toggleRanges(value === true)}
        />
        <Label htmlFor={`${id}-uses-ranges`} className="cursor-pointer">
          Seleccionar rangos
        </Label>
      </div>
      {checked && (
        <Button type="button" size="sm" variant="outline" onClick={openRangeDialog}>
          Configurar
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gold-scrollbar max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-4xl overflow-y-auto overscroll-contain p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Seleccionar rangos del profesional</DialogTitle>
            <DialogDescription>
              Todos los días laborables quedan activos. Los días sin rangos usan todo el horario del
              profesional; cuando configures rangos, deben ser dos o más y no superponerse.
            </DialogDescription>
          </DialogHeader>
          <ServiceRangesFields
            id={id}
            weeklyRanges={draftWeeklyRanges}
            dateRanges={draftDateRanges}
            professional={professional}
            onChange={(nextWeeklyRanges, nextDateRanges) => {
              setDraftWeeklyRanges(nextWeeklyRanges);
              setDraftDateRanges(nextDateRanges);
            }}
          />
          <DialogFooter>
            <Button type="button" onClick={saveRanges}>
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ServiceRangesFields({
  id,
  weeklyRanges,
  dateRanges,
  professional,
  onChange,
}: {
  id: string;
  weeklyRanges: ProfessionalServiceWeeklyRanges[];
  dateRanges: ProfessionalServiceDateRanges[];
  professional: Partial<Professional>;
  onChange: (
    weeklyRanges: ProfessionalServiceWeeklyRanges[],
    dateRanges: ProfessionalServiceDateRanges[],
  ) => void;
}) {
  const weekdaysWithSchedule = WEEKDAYS.flatMap((day) => {
    const window = getProfessionalWeekdayWindow(professional, day.id);
    return window ? [{ ...day, window }] : [];
  });
  const today = format(startOfToday(), "yyyy-MM-dd");
  const datesWithSchedule = (professional.scheduleDates ?? []).flatMap((schedule) => {
    if (schedule.date < today) return [];
    const window = getProfessionalDateWindow(professional, schedule.date);
    return window ? [{ ...schedule, window }] : [];
  });

  function setDateEnabled(date: string, enabled: boolean) {
    const nextRanges = enabled
      ? [...dateRanges, { date, ranges: [] }].sort((a, b) => a.date.localeCompare(b.date))
      : dateRanges.filter((entry) => entry.date !== date);
    onChange(weeklyRanges, nextRanges);
  }

  function updateWeekdayRanges(dayOfWeek: number, ranges: ProfessionalServiceTimeRange[]) {
    onChange(
      weeklyRanges.map((entry) => (entry.dayOfWeek === dayOfWeek ? { ...entry, ranges } : entry)),
      dateRanges,
    );
  }

  function updateDateRanges(date: string, ranges: ProfessionalServiceTimeRange[]) {
    onChange(
      weeklyRanges,
      dateRanges.map((entry) => (entry.date === date ? { ...entry, ranges } : entry)),
    );
  }

  return (
    <div className="space-y-4 rounded-xl border border-border p-3">
      <div>
        <p className="text-sm font-medium">Seleccionar rangos del profesional</p>
        <p className="text-xs text-muted-foreground">
          Todos los días laborables quedan activos. Si no configurás rangos en un día, se usa todo
          el horario del profesional; cada día con rangos necesita al menos dos, sin superponerse.
        </p>
      </div>
      {weekdaysWithSchedule.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {weekdaysWithSchedule.map((day) => {
            const configuration = weeklyRanges.find((entry) => entry.dayOfWeek === day.id) ?? {
              dayOfWeek: day.id,
              ranges: [],
            };
            return (
              <section key={`${id}-weekday-${day.id}`} className="rounded-lg bg-muted/50 p-3">
                <div className="flex items-start gap-2">
                  <Checkbox
                    id={`${id}-weekday-${day.id}`}
                    checked
                    disabled
                    className="disabled:cursor-default disabled:opacity-100"
                  />
                  <div className="min-w-0">
                    <Label htmlFor={`${id}-weekday-${day.id}`} className="cursor-default">
                      {day.label} · {day.window.start} a {day.window.end}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {configuration.ranges.length > 0
                        ? "Turnos por rango"
                        : "Día completo · horario del profesional"}
                    </p>
                  </div>
                </div>
                <ServiceTimeRangeList
                  id={`${id}-weekday-${day.id}`}
                  ranges={configuration.ranges}
                  minTime={day.window.start}
                  maxTime={day.window.end}
                  onChange={(ranges) => updateWeekdayRanges(day.id, ranges)}
                />
              </section>
            );
          })}
        </div>
      )}
      {datesWithSchedule.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-sm font-medium">Excepciones de horario</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {datesWithSchedule.map((schedule) => {
              const configuration = dateRanges.find((entry) => entry.date === schedule.date);
              return (
                <section key={`${id}-date-${schedule.date}`} className="rounded-lg bg-muted/50 p-3">
                  <div className="flex items-start gap-2">
                    <Checkbox
                      id={`${id}-date-${schedule.date}`}
                      checked={Boolean(configuration)}
                      onCheckedChange={(checked) => setDateEnabled(schedule.date, checked === true)}
                    />
                    <div className="min-w-0">
                      <Label htmlFor={`${id}-date-${schedule.date}`} className="cursor-pointer">
                        {format(parseISO(`${schedule.date}T12:00:00`), "EEEE d 'de' MMMM", {
                          locale: es,
                        })}{" "}
                        · {schedule.window.start} a {schedule.window.end}
                      </Label>
                      <p className="text-xs text-muted-foreground">Seleccionar rangos</p>
                    </div>
                  </div>
                  {configuration ? (
                    <>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {configuration.ranges.length > 0
                          ? "Turnos por rango"
                          : "Día completo · horario de la excepción"}
                      </p>
                      <ServiceTimeRangeList
                        id={`${id}-date-${schedule.date}`}
                        ranges={configuration.ranges}
                        minTime={schedule.window.start}
                        maxTime={schedule.window.end}
                        onChange={(ranges) => updateDateRanges(schedule.date, ranges)}
                      />
                    </>
                  ) : null}
                </section>
              );
            })}
          </div>
        </div>
      )}
      {weekdaysWithSchedule.length === 0 && datesWithSchedule.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Primero configurá los horarios semanales o las excepciones del profesional.
        </p>
      )}
    </div>
  );
}

function ServiceTimeRangeList({
  id,
  ranges,
  minTime,
  maxTime,
  onChange,
}: {
  id: string;
  ranges: ProfessionalServiceTimeRange[];
  minTime: string;
  maxTime: string;
  onChange: (ranges: ProfessionalServiceTimeRange[]) => void;
}) {
  function updateRange(index: number, patch: Partial<ProfessionalServiceTimeRange>) {
    onChange(
      ranges.map((range, rangeIndex) => (rangeIndex === index ? { ...range, ...patch } : range)),
    );
  }

  return (
    <div className="mt-3 space-y-2">
      {ranges.map((range, index) => (
        <div
          key={`${id}-range-${index}`}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2"
        >
          <Input
            type="time"
            step="900"
            min={minTime}
            max={maxTime}
            value={range.start}
            className="min-w-0"
            aria-label={`Inicio del rango ${index + 1}`}
            onChange={(event) => updateRange(index, { start: event.target.value })}
          />
          <span className="text-xs text-muted-foreground">a</span>
          <Input
            type="time"
            step="900"
            min={minTime}
            max={maxTime}
            value={range.end}
            className="min-w-0"
            aria-label={`Fin del rango ${index + 1}`}
            onChange={(event) => updateRange(index, { end: event.target.value })}
          />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="shrink-0"
            aria-label={`Quitar rango ${index + 1}`}
            onClick={() => onChange(ranges.filter((_, rangeIndex) => rangeIndex !== index))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          const nextRange = getNextServiceRange(ranges, minTime, maxTime);
          if (nextRange) onChange([...ranges, nextRange]);
        }}
        disabled={!getNextServiceRange(ranges, minTime, maxTime)}
      >
        <Plus className="mr-2 h-4 w-4" />
        Agregar rango
      </Button>
    </div>
  );
}

function ServiceDurationFields({
  id,
  duration,
  isFullDay,
  usesRanges,
  className,
  onDurationChange,
  onFullDayChange,
}: {
  id: string;
  duration: number;
  isFullDay: boolean;
  usesRanges: boolean;
  className?: string;
  onDurationChange: (duration: number) => void;
  onFullDayChange: (isFullDay: boolean) => void;
}) {
  const [unit, setUnit] = useState<"minutes" | "hours">(
    duration > 0 && duration % 60 === 0 ? "hours" : "minutes",
  );
  const multiplier = unit === "hours" ? 60 : 1;
  const amount = duration > 0 ? duration / multiplier : "";
  const isDurationDisabled = isFullDay || usesRanges;

  return (
    <div className={`min-w-0 space-y-2 ${className ?? ""}`}>
      <Label
        htmlFor={`${id}-duration`}
        className="text-xs uppercase tracking-widest text-muted-foreground"
      >
        Duración
      </Label>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_8rem] gap-2">
        <Input
          id={`${id}-duration`}
          type="number"
          min={unit === "hours" ? "0.0167" : "1"}
          max={unit === "hours" ? "24" : "1440"}
          step={unit === "hours" ? "any" : "1"}
          inputMode="decimal"
          value={isDurationDisabled ? "" : amount}
          onChange={(event) => {
            const value = Number(event.target.value);
            onDurationChange(Number.isFinite(value) ? Math.round(value * multiplier) : 0);
          }}
          disabled={isDurationDisabled}
          placeholder={usesRanges ? "Según rangos" : isFullDay ? "Según horario" : ""}
          className="min-w-0"
        />
        <Select
          value={unit}
          onValueChange={(value) => {
            if (value === "minutes" || value === "hours") setUnit(value);
          }}
          disabled={isDurationDisabled}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="minutes">Minutos</SelectItem>
            <SelectItem value="hours">Horas</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-start gap-2 pt-1">
        <Checkbox
          id={`${id}-full-day`}
          checked={isFullDay}
          onCheckedChange={(checked) => onFullDayChange(checked === true)}
        />
        <div>
          <Label htmlFor={`${id}-full-day`} className="cursor-pointer">
            Día completo
          </Label>
        </div>
      </div>
    </div>
  );
}
