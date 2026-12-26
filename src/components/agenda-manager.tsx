import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  CalendarDays,
  Clock3,
  Copy,
  Plus,
  Scissors,
  Search,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { AuthRequired } from "@/components/auth-required";
import { LoadingScreen } from "@/components/loading-screen";
import { SiteHeader } from "@/components/site-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bookingStore,
  canArchiveBooking,
  canDeleteBooking,
  compareBookingsByAppointmentRecency,
  getBarber,
  getBookingArchiveLabel,
  hasPaymentReportedOrApproved,
  hasUnresolvedPaymentReport,
  type Booking,
} from "@/lib/booking-store";
import { useAppAuth } from "@/lib/auth-context";
import {
  archiveBooking,
  archiveBookings,
  BOOKING_HIGHLIGHT_KEY,
  confirmBookingRefund,
  MAX_BOOKING_RECEIPT_SIZE,
  getAvailableStores,
  uploadBookingReceipt,
  permanentlyDeleteArchivedBooking,
  permanentlyDeleteArchivedBookings,
  refreshAdminBookings,
  refreshCloudData,
  restoreArchivedBooking,
  restoreArchivedBookings,
} from "@/lib/cloud-sync";
import {
  formatBookingDuration,
  formatDuration,
  getAvailableSlotCapacities,
  getProfessionalService,
  getServiceRangesForDate,
  getServiceDurationForDate,
  isServiceFullDayForDate,
  isProfessionalAvailableOnDate,
  professionalStore,
} from "@/lib/professional-store";

export function AgendaManager() {
  const { isAuthenticated, isLoading, role } = useAppAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [editMode, setEditMode] = useState<"attendance" | "turno" | "payment" | null>(null);
  const [editedDate, setEditedDate] = useState("");
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [editedTime, setEditedTime] = useState("");
  const [editedProfessionalId, setEditedProfessionalId] = useState("");
  const [editedServiceIds, setEditedServiceIds] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [processingBookingId, setProcessingBookingId] = useState<string | null>(null);
  const [processingBookingStatus, setProcessingBookingStatus] = useState<Booking["status"] | null>(
    null,
  );
  const [deletingBookingId, setDeletingBookingId] = useState<string | null>(null);
  const [deletingVisibleBookings, setDeletingVisibleBookings] = useState(false);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [archiveSearch, setArchiveSearch] = useState("");
  const [bookingSearch, setBookingSearch] = useState("");
  const [bookingPage, setBookingPage] = useState(1);
  const [restoringBookingId, setRestoringBookingId] = useState<string | null>(null);
  const [archivedBookingPage, setArchivedBookingPage] = useState(1);
  const [restoringAllArchivedBookings, setRestoringAllArchivedBookings] = useState(false);
  const [permanentlyDeletingBookingId, setPermanentlyDeletingBookingId] = useState<string | null>(
    null,
  );
  const [deletingAllArchivedBookings, setDeletingAllArchivedBookings] = useState(false);
  const [refundDialogBooking, setRefundDialogBooking] = useState<Booking | null>(null);
  const [receiptDialogBooking, setReceiptDialogBooking] = useState<Booking | null>(null);
  const [uploadingReceiptId, setUploadingReceiptId] = useState<string | null>(null);
  const [confirmingRefundId, setConfirmingRefundId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [highlightedBookingId, setHighlightedBookingId] = useState("");
  const highlightTimeout = useRef<number | null>(null);
  const receiptFileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const reload = () => setBookings(bookingStore.all());
    reload();
    window.addEventListener("bookings:changed", reload);
    return () => window.removeEventListener("bookings:changed", reload);
  }, []);

  useEffect(() => {
    const activateHighlight = () => {
      const bookingId = sessionStorage.getItem(BOOKING_HIGHLIGHT_KEY);
      const booking = bookings.find((item) => item.id === bookingId);
      if (!bookingId || !booking) return;
      sessionStorage.removeItem(BOOKING_HIGHLIGHT_KEY);
      setHighlightedBookingId(bookingId);
      const isArchived = Boolean(getBookingArchiveLabel(booking, currentTime, "admin"));
      if (isArchived) {
        setArchiveSearch("");
        setArchiveDialogOpen(true);
      }
      window.setTimeout(
        () =>
          document
            .getElementById(`${isArchived ? "archived-" : ""}booking-${bookingId}`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" }),
        isArchived ? 100 : 0,
      );
      if (highlightTimeout.current !== null) window.clearTimeout(highlightTimeout.current);
      highlightTimeout.current = window.setTimeout(() => setHighlightedBookingId(""), 4000);
    };
    activateHighlight();
    window.addEventListener("mi-turno-ya:highlight-booking", activateHighlight);
    return () => window.removeEventListener("mi-turno-ya:highlight-booking", activateHighlight);
  }, [bookings, currentTime]);

  useEffect(() => {
    let active = true;
    let refreshInFlight = false;
    const refresh = () => {
      if (!active || document.hidden || refreshInFlight) return;
      refreshInFlight = true;
      void refreshAdminBookings()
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
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!selectedBooking) return;
    setEditedDate(selectedBooking.date);
    setEditedTime(selectedBooking.time);
    setEditedProfessionalId(selectedBooking.barberId);
    setEditedServiceIds(selectedBooking.serviceIds.length ? selectedBooking.serviceIds : [""]);
  }, [selectedBooking]);

  const professionals = professionalStore.all();
  const editedProfessional =
    professionals.find((professional) => professional.id === editedProfessionalId) ??
    professionals[0];
  const editedServices = editedServiceIds
    .map((id) => editedProfessional?.services.find((service) => service.id === id))
    .filter((service) => service !== undefined);
  const editedIsFullDayBooking = editedServices.some((service) => service.isFullDay);
  const editedDateValue = editedDate ? parseISO(`${editedDate}T12:00:00`) : null;
  const editedDuration =
    editedProfessional && editedDateValue && !Number.isNaN(editedDateValue.getTime())
      ? getServiceDurationForDate(editedProfessional, editedDateValue, editedServiceIds, editedTime)
      : 0;
  const editedServiceRanges =
    editedIsFullDayBooking && editedProfessional && editedDateValue
      ? getServiceRangesForDate(editedProfessional, editedDateValue, editedServiceIds[0] ?? "")
      : undefined;
  const editedTotalPrice = editedServices.reduce((total, service) => total + service.price, 0);
  const availableSlots = useMemo(() => {
    if (
      !editedProfessional ||
      !editedDate ||
      editedServices.length !== editedServiceIds.length ||
      (!editedIsFullDayBooking && !editedDuration)
    )
      return [];
    const date = parseISO(`${editedDate}T12:00:00`);
    if (Number.isNaN(date.getTime())) return [];
    const slots = getAvailableSlotCapacities(
      editedProfessional,
      date,
      editedDuration,
      bookings,
      selectedBooking?.id ?? "",
      editedProfessional.storeCode,
      editedServiceRanges,
    );
    const currentDate = format(new Date(currentTime), "yyyy-MM-dd");
    if (editedDate !== currentDate) return slots;
    const currentClock = format(new Date(currentTime), "HH:mm");
    return slots.filter((slot) => slot.time > currentClock);
  }, [
    bookings,
    editedDate,
    editedDuration,
    editedIsFullDayBooking,
    editedProfessional,
    editedServiceIds,
    editedServiceRanges,
    editedServices,
    selectedBooking,
    currentTime,
  ]);

  useEffect(() => {
    if (
      !selectedBooking ||
      editMode !== "turno" ||
      !editedDate ||
      !editedServices.length ||
      !editedTime
    )
      return;
    if (!availableSlots.some((slot) => slot.time === editedTime)) setEditedTime("");
  }, [availableSlots, editMode, editedDate, editedTime, editedServices.length, selectedBooking]);

  if (isLoading) return <LoadingScreen message="Preparando tu agenda" />;
  if (!isAuthenticated || role !== "admin")
    return (
      <>
        <SiteHeader />
        <AuthRequired role="admin" title="Agenda" />
      </>
    );

  function openDialog(booking: Booking, mode: "attendance" | "turno" | "payment") {
    setSelectedBooking(booking);
    setEditMode(mode);
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setSelectedBooking(null);
    setEditMode(null);
  }

  async function saveBookingEdit() {
    if (!selectedBooking || editMode !== "turno" || savingEdit) return;
    const professional = professionalStore.get(editedProfessionalId);
    const services = editedServiceIds.map((id) =>
      professional?.services.find((item) => item.id === id),
    );
    if (
      !professional ||
      !editedServiceIds.length ||
      services.some((service) => !service) ||
      new Set(editedServiceIds).size !== editedServiceIds.length
    ) {
      toast.error("Elegí un profesional y servicio válidos.");
      return;
    }
    if (!editedDate || !availableSlots.some((slot) => slot.time === editedTime)) {
      toast.error("Elegí una fecha y un horario disponibles para los servicios seleccionados.");
      return;
    }
    const validServices = services.filter((service) => service !== undefined);
    setSavingEdit(true);
    try {
      await bookingStore.update(selectedBooking.id, {
        barberId: professional.id,
        serviceIds: validServices.map((service) => service.id),
        duration: getServiceDurationForDate(
          professional,
          parseISO(`${editedDate}T12:00:00`),
          validServices.map((service) => service.id),
          editedTime,
        ),
        totalPrice: validServices.reduce((total, service) => total + service.price, 0),
        date: editedDate,
        time: editedTime,
      });
      toast.success("Turno modificado.");
      closeDialog();
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo guardar el cambio.";
      if (message.toLowerCase().includes("acaba de ser reservado")) {
        setEditedTime("");
        await refreshCloudData().catch(() => undefined);
        toast.error("Ese horario ya fue reservado. Actualizamos la disponibilidad; elegí otro.");
      } else {
        toast.error(message);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function updateBooking(id: string, patch: Partial<Booking>, success: string) {
    if (processingBookingId) return;
    setProcessingBookingId(id);
    setProcessingBookingStatus(patch.status ?? null);
    try {
      await bookingStore.update(id, patch);
      toast.success(success);
      closeDialog();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo actualizar el turno.");
    } finally {
      setProcessingBookingId(null);
      setProcessingBookingStatus(null);
    }
  }

  async function archiveTurn(booking: Booking) {
    if (deletingBookingId) return;
    if (!canArchiveBooking(booking)) {
      toast.error(
        "Solo se puede borrar un turno pagado, asistido, cancelado o con la devolución realizada.",
      );
      return;
    }
    setDeletingBookingId(booking.id);
    try {
      const result = await archiveBooking(booking.id);
      setBookings((current) =>
        current.map((item) => (item.id === booking.id ? result.booking : item)),
      );
      toast.success("Turno archivado. Podés consultarlo en Turnos borrados/antiguos.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo archivar el turno.");
    } finally {
      setDeletingBookingId(null);
    }
  }

  async function archiveVisibleTurns() {
    if (deletingVisibleBookings || deletingBookingId) return;
    const eligibleBookings = eligibleVisibleBookings;
    if (!eligibleBookings.length) {
      toast.error("No hay turnos disponibles para borrar en el listado actual.");
      return;
    }
    setDeletingVisibleBookings(true);
    try {
      const { bookings: archived, failedCount } = await archiveBookings(
        eligibleBookings.map((booking) => booking.id),
      );
      if (archived.length) {
        const archivedById = new Map(archived.map((booking) => [booking.id, booking]));
        setBookings((current) => current.map((booking) => archivedById.get(booking.id) ?? booking));
      }
      toast[failedCount ? "error" : "success"](
        failedCount
          ? `Se borraron ${archived.length} turnos; ${failedCount} no se pudieron borrar.`
          : `Se borraron ${archived.length} turnos.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudieron borrar los turnos.");
    } finally {
      setDeletingVisibleBookings(false);
    }
  }

  async function restoreTurn(booking: Booking) {
    if (restoringBookingId || restoringAllArchivedBookings) return;
    setRestoringBookingId(booking.id);
    try {
      const result = await restoreArchivedBooking(booking.id);
      setBookings((current) =>
        current.map((item) => (item.id === booking.id ? result.booking : item)),
      );
      toast.success("Turno restaurado en la agenda.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo restaurar el turno.");
    } finally {
      setRestoringBookingId(null);
    }
  }

  async function restoreAllArchivedTurns() {
    if (restoringAllArchivedBookings || restoringBookingId || !archivedBookings.length) return;
    setRestoringAllArchivedBookings(true);
    try {
      const { bookings: restoredBookings, failedCount } = await restoreArchivedBookings(
        archivedBookings.map((booking) => booking.id),
      );
      if (restoredBookings.length) {
        const restoredById = new Map(restoredBookings.map((booking) => [booking.id, booking]));
        setBookings((current) => current.map((booking) => restoredById.get(booking.id) ?? booking));
      }
      if (failedCount) {
        toast.error(
          `Se restauraron ${restoredBookings.length} turnos; ${failedCount} no se pudieron restaurar.`,
        );
      } else {
        toast.success(`Se restauraron ${restoredBookings.length} turnos.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudieron restaurar los turnos.");
    } finally {
      setRestoringAllArchivedBookings(false);
    }
  }

  async function permanentlyDeleteTurn(booking: Booking) {
    if (permanentlyDeletingBookingId || deletingAllArchivedBookings) return;
    if (!canDeleteBooking(booking)) {
      toast.error(
        "Solo se puede borrar un turno pagado, asistido, cancelado o con la devolución realizada.",
      );
      return;
    }
    setPermanentlyDeletingBookingId(booking.id);
    try {
      await permanentlyDeleteArchivedBooking(booking.id);
      setBookings((current) => current.filter((item) => item.id !== booking.id));
      toast.success("Turno eliminado definitivamente.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo borrar definitivamente el turno.",
      );
    } finally {
      setPermanentlyDeletingBookingId(null);
    }
  }

  async function permanentlyDeleteAllArchivedTurns() {
    if (permanentlyDeletingBookingId || deletingAllArchivedBookings || !archivedBookings.length)
      return;
    const deletableBookings = archivedBookings.filter(canDeleteBooking);
    if (!deletableBookings.length) {
      toast.error(
        "No hay turnos pagados, asistidos, cancelados o con la devolución realizada para borrar.",
      );
      return;
    }
    setDeletingAllArchivedBookings(true);
    let deletedCount = 0;
    let failedCount = archivedBookings.length - deletableBookings.length;
    try {
      const result = await permanentlyDeleteArchivedBookings(
        deletableBookings.map((booking) => booking.id),
      );
      deletedCount = result.bookings.length;
      failedCount += result.failedCount;
      const deletedIds = new Set(result.bookings.map((booking) => booking.id));
      if (deletedIds.size)
        setBookings((current) => current.filter((booking) => !deletedIds.has(booking.id)));
      if (failedCount) {
        toast.error(
          `Se eliminaron ${deletedCount} turnos; ${failedCount} no cumplen los requisitos para borrarse.`,
        );
      } else {
        toast.success(`Se eliminaron ${deletedCount} turnos definitivamente.`);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudieron borrar los turnos seleccionados.",
      );
    } finally {
      setDeletingAllArchivedBookings(false);
    }
  }

  async function cancelBooking(booking: Booking) {
    if (cancellingBookingId || booking.status === "cancelled") return;
    if (hasUnresolvedPaymentReport(booking)) {
      toast.error("Primero revisá el pago informado e indicá si fue recibido o no.");
      return;
    }
    const appointmentAt = Date.parse(`${booking.date}T${booking.time}:00-03:00`);
    if (!Number.isFinite(appointmentAt) || appointmentAt <= Date.now()) {
      toast.error("No se puede cancelar un turno que ya comenzó o cuya fecha no es válida.");
      return;
    }
    setCancellingBookingId(booking.id);
    try {
      await bookingStore.update(booking.id, { status: "cancelled", cancelledBy: "professional" });
      toast.success(
        hasPaymentReportedOrApproved(booking)
          ? "Turno cancelado. Corresponde devolver el 100% del pago; el cliente podrá solicitarlo desde Mis turnos."
          : "Turno cancelado. No había un pago informado o confirmado para devolver.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo cancelar el turno.");
    } finally {
      setCancellingBookingId(null);
    }
  }

  async function confirmRefund(booking: Booking) {
    if (confirmingRefundId || booking.paymentCancellationStatus !== "requested") return;
    setConfirmingRefundId(booking.id);
    try {
      const result = await confirmBookingRefund(booking.id);
      setBookings((current) =>
        current.map((item) => (item.id === booking.id ? result.booking : item)),
      );
      setRefundDialogBooking(null);
      toast.success("Devolución confirmada. El cliente recibirá una notificación.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo confirmar la devolución.");
    } finally {
      setConfirmingRefundId(null);
    }
  }

  async function attachReceipt(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !receiptDialogBooking || uploadingReceiptId) return;
    if (file.size > MAX_BOOKING_RECEIPT_SIZE) {
      toast.error("El PDF no puede superar los 3 MB.");
      return;
    }
    if (file.type && file.type !== "application/pdf") {
      toast.error("Seleccioná un archivo PDF.");
      return;
    }

    const booking = receiptDialogBooking;
    setUploadingReceiptId(booking.id);
    try {
      const receipt = await uploadBookingReceipt(booking.id, file);
      setBookings((current) =>
        current.map((item) => (item.id === booking.id ? { ...item, ...receipt } : item)),
      );
      setReceiptDialogBooking((current) =>
        current?.id === booking.id ? { ...current, ...receipt } : current,
      );
      toast.success("Remito adjuntado. El cliente ya puede descargarlo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo adjuntar el remito.");
    } finally {
      setUploadingReceiptId(null);
    }
  }

  async function copyRefundDestination(booking: Booking) {
    const destination = booking.refundDestination ?? booking.refundCbu;
    if (!destination) return;
    try {
      await navigator.clipboard.writeText(destination);
      toast.success(`${booking.refundDestinationType === "alias" ? "Alias" : "CBU"} copiado.`);
    } catch {
      toast.error("No se pudo copiar el CBU o alias.");
    }
  }

  const archivedBookings = bookings
    .filter(
      (booking) =>
        !booking.adminPermanentlyDeletedAt && getBookingArchiveLabel(booking, currentTime, "admin"),
    )
    .sort(compareBookingsByAppointmentRecency);
  const normalizedArchiveSearch = archiveSearch
    .trim()
    .toLocaleLowerCase("es-AR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const filteredArchivedBookings = archivedBookings.filter((booking) => {
    if (!normalizedArchiveSearch) return true;
    const professional = getBarber(booking.barberId);
    const services = booking.serviceIds
      .map((id) => getProfessionalService(booking.barberId, id)?.name ?? "")
      .join(" ");
    const appointmentDate = parseISO(`${booking.date}T${booking.time}`);
    const searchable = [
      booking.customer.fullName,
      booking.customer.email,
      booking.customer.phone,
      professional?.name,
      professional?.specialty,
      services,
      booking.date,
      booking.time,
      format(appointmentDate, "EEEE d 'de' MMMM yyyy", { locale: es }),
      booking.customer.paymentMethod,
      booking.status,
      getBookingArchiveLabel(booking, currentTime, "admin"),
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("es-AR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return normalizedArchiveSearch.split(/\s+/).every((term) => searchable.includes(term));
  });
  const totalArchivedBookingPages = Math.ceil(filteredArchivedBookings.length / 15);
  const currentArchivedBookingPage = Math.min(
    archivedBookingPage,
    Math.max(totalArchivedBookingPages, 1),
  );
  const paginatedArchivedBookings = filteredArchivedBookings.slice(
    (currentArchivedBookingPage - 1) * 15,
    currentArchivedBookingPage * 15,
  );
  const visibleBookings = bookings
    .filter(
      (booking) =>
        !booking.adminPermanentlyDeletedAt &&
        !getBookingArchiveLabel(booking, currentTime, "admin"),
    )
    .sort((a, b) => {
      if (!!a.isTest === !!b.isTest) return compareBookingsByAppointmentRecency(a, b);
      return a.isTest ? 1 : -1;
    });
  const normalizedBookingSearch = bookingSearch
    .trim()
    .toLocaleLowerCase("es-AR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const filteredVisibleBookings = visibleBookings.filter((booking) => {
    if (!normalizedBookingSearch) return true;
    const professional = getBarber(booking.barberId);
    const services = booking.serviceIds
      .map((id) => getProfessionalService(booking.barberId, id)?.name ?? "")
      .join(" ");
    const appointmentDate = parseISO(`${booking.date}T${booking.time}`);
    const searchable = [
      booking.customer.fullName,
      booking.customer.email,
      booking.customer.phone,
      professional?.name,
      professional?.specialty,
      services,
      booking.date,
      booking.time,
      format(appointmentDate, "EEEE d 'de' MMMM yyyy", { locale: es }),
      booking.customer.paymentMethod,
      booking.status,
      booking.id,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("es-AR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return normalizedBookingSearch.split(/\s+/).every((term) => searchable.includes(term));
  });
  const eligibleVisibleBookings = filteredVisibleBookings.filter(
    (booking) =>
      canArchiveBooking(booking) &&
      (booking.status === "cancelled" ||
        booking.status === "completed" ||
        booking.status === "no-show"),
  );
  const totalBookingPages = Math.ceil(filteredVisibleBookings.length / 15);
  const currentBookingPage = Math.min(bookingPage, Math.max(totalBookingPages, 1));
  const paginatedBookings = filteredVisibleBookings.slice(
    (currentBookingPage - 1) * 15,
    currentBookingPage * 15,
  );

  return (
    <div className="min-h-screen bg-gradient-dark">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
        <section className="w-full rounded-3xl border border-gold/30 bg-card p-6">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-gold">Control</p>
              <h1 className="mt-1 font-display text-2xl font-semibold">Agenda</h1>
            </div>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
              <Button
                type="button"
                variant="outline"
                className="h-9 min-w-0 w-full whitespace-nowrap px-2 text-[11px] sm:w-auto sm:px-4 sm:text-sm"
                onClick={() => setArchiveDialogOpen(true)}
              >
                Turnos borrados/antiguos
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="h-9 min-w-0 w-full whitespace-nowrap px-2 text-[11px] sm:w-auto sm:px-4 sm:text-sm"
                disabled={
                  deletingVisibleBookings ||
                  deletingBookingId !== null ||
                  !eligibleVisibleBookings.length
                }
                onClick={() => void archiveVisibleTurns()}
              >
                {deletingVisibleBookings
                  ? "Borrando turnos..."
                  : `Borrar turnos (${eligibleVisibleBookings.length})`}
              </Button>
            </div>
          </div>
          <label className="relative mb-4 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={bookingSearch}
              onChange={(event) => {
                setBookingSearch(event.target.value);
                setBookingPage(1);
              }}
              placeholder="Buscar turno..."
              className="pl-9"
              aria-label="Buscar turnos"
            />
          </label>
          {!filteredVisibleBookings.length ? (
            <p className="text-sm text-muted-foreground">
              {visibleBookings.length
                ? "No encontramos turnos con esa búsqueda."
                : "No hay turnos reservados."}
            </p>
          ) : (
            <div className="space-y-2">
              {paginatedBookings.map((booking) => {
                const professional = getBarber(booking.barberId);
                const services = booking.serviceIds
                  .map((id) => getProfessionalService(booking.barberId, id)?.name)
                  .filter(Boolean)
                  .join(", ");
                const appointmentDate = parseISO(`${booking.date}T${booking.time}`);
                const bookingServices = booking.serviceIds
                  .map((id) => professional?.services.find((service) => service.id === id))
                  .filter((service) => service !== undefined);
                const isFullDayBooking = bookingServices.some(
                  (service) =>
                    professional &&
                    isServiceFullDayForDate(professional, appointmentDate, service.id),
                );
                const rangeService = bookingServices.find(
                  (service) =>
                    service.isFullDay ||
                    (service.usesRanges ??
                      Boolean(
                        service.ranges?.length ||
                        service.weeklyRanges?.length ||
                        service.dateRanges?.length,
                      )),
                );
                const selectedRange =
                  professional && rangeService
                    ? getServiceRangesForDate(professional, appointmentDate, rangeService.id).find(
                        (range) => range.start === booking.time,
                      )
                    : undefined;
                const durationLabel = isFullDayBooking
                  ? `${formatBookingDuration(booking.duration)} (día completo)`
                  : selectedRange
                    ? `${selectedRange.start}–${selectedRange.end} (${formatBookingDuration(booking.duration)})`
                    : formatBookingDuration(booking.duration);
                const date = appointmentDate;
                const paymentMethodLabel =
                  booking.customer.paymentMethod === "efectivo"
                    ? "Efectivo"
                    : booking.customer.paymentMethod === "transferencia"
                      ? "Transferencia bancaria"
                      : booking.customer.paymentMethod === "tarjeta o mercado pago"
                        ? "Tarjeta o Mercado Pago"
                        : "No especificado";
                const isActiveBooking =
                  booking.status === "confirmed" || booking.status === "pending-payment";
                const reviewCancelledClientPayment =
                  booking.status === "cancelled" &&
                  booking.cancelledBy === "client" &&
                  booking.clientCancellationRefundEligible === true &&
                  hasUnresolvedPaymentReport(booking);
                const appointmentAt = Date.parse(`${booking.date}T${booking.time}:00-03:00`);
                const appointmentAlreadyStarted =
                  !Number.isFinite(appointmentAt) || appointmentAt <= currentTime;
                const cancellationPolicy =
                  booking.cancellationPolicyAtBooking ??
                  getAvailableStores().find((store) => store.code === booking.storeCode)?.settings;
                const professionalCancellationNeedsRefund =
                  booking.status === "cancelled" &&
                  booking.cancelledBy === "professional" &&
                  hasPaymentReportedOrApproved(booking);
                const refundNotAllowed =
                  !professionalCancellationNeedsRefund &&
                  (cancellationPolicy?.noRefunds ||
                    cancellationPolicy?.allowRefunds === false ||
                    (cancellationPolicy?.refundPercent ?? 100) <= 0);
                const refundPercent = professionalCancellationNeedsRefund
                  ? 100
                  : (cancellationPolicy?.refundPercent ?? 100);
                const refundWindowMinutes = cancellationPolicy?.cancellationWindowMinutes ?? 30;
                return (
                  <div
                    key={booking.id}
                    id={`booking-${booking.id}`}
                    className={`flex flex-col items-stretch gap-3 rounded-xl border p-4 text-center transition-colors duration-300 xl:grid xl:grid-cols-[4.5rem_minmax(12rem,1fr)_auto_minmax(14rem,0.8fr)_minmax(22rem,1.3fr)] xl:items-center xl:gap-4 xl:text-left ${highlightedBookingId === booking.id ? "border-gold bg-gold/20 ring-2 ring-gold/70" : "border-gold/30 bg-card"}`}
                  >
                    <div className="flex w-full flex-col gap-3 xl:hidden">
                      <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                        <div className="flex w-18 shrink-0 flex-col items-center rounded-lg bg-gold/10 px-1.5 py-2 text-gold">
                          <span className="text-[10px] uppercase tracking-widest">
                            {format(date, "EEE", { locale: es })}
                          </span>
                          <span className="font-display text-xl font-semibold">
                            {format(date, "dd/MM")}
                          </span>
                          <span className="text-[10px]">{booking.time}</span>
                        </div>
                        <div className="min-w-0 text-center">
                          <div className="font-medium">
                            {professional?.name ?? "Profesional"}
                            {professional?.specialty ? ` · ${professional.specialty}` : ""}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {services || "Servicio"} · {durationLabel}
                          </div>
                        </div>
                      </div>
                      <div className="min-w-0 text-center text-xs text-muted-foreground">
                        <span className="block wrap-break-word font-medium text-foreground">
                          {booking.customer.fullName}
                        </span>
                        {booking.customer.phone && (
                          <span className="block break-all">{booking.customer.phone}</span>
                        )}
                        {booking.customer.email && (
                          <span className="block break-all">{booking.customer.email}</span>
                        )}
                        {booking.customer.notes?.trim() && (
                          <span className="mt-1 block whitespace-pre-wrap break-words">
                            <span className="font-medium text-foreground">Observaciones: </span>
                            {booking.customer.notes.trim()}
                          </span>
                        )}
                      </div>
                      <div className="mx-auto w-fit rounded-lg border border-gold/20 bg-gold/5 px-3 py-2 text-center font-display text-lg font-semibold text-gold">
                        ${booking.totalPrice.toLocaleString("es-AR")}
                      </div>
                    </div>
                    <div className="hidden xl:contents">
                      <div className="flex w-18 shrink-0 flex-col items-center rounded-lg bg-gold/10 px-1.5 py-2 text-gold xl:col-start-1 xl:row-start-1">
                        <span className="text-[10px] uppercase tracking-widest">
                          {format(date, "EEE", { locale: es })}
                        </span>
                        <span className="font-display text-xl font-semibold">
                          {format(date, "dd/MM")}
                        </span>
                        <span className="text-[10px]">{booking.time}</span>
                      </div>
                      <div className="min-w-0 xl:col-start-2 xl:row-start-1">
                        <div className="font-medium">
                          {professional?.name ?? "Profesional"}
                          {professional?.specialty ? ` · ${professional.specialty}` : ""}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {services || "Servicio"} · {durationLabel}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          <span className="block wrap-break-word font-medium text-foreground">
                            {booking.customer.fullName}
                          </span>
                          {booking.customer.phone && (
                            <span className="block break-all">{booking.customer.phone}</span>
                          )}
                          {booking.customer.email && (
                            <span className="block break-all">{booking.customer.email}</span>
                          )}
                          {booking.customer.notes?.trim() && (
                            <span className="mt-1 block whitespace-pre-wrap break-words">
                              <span className="font-medium text-foreground">Observaciones: </span>
                              {booking.customer.notes.trim()}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 font-display text-base font-semibold text-gold xl:col-start-3 xl:row-start-1 xl:justify-self-start xl:rounded-lg xl:border xl:border-gold/20 xl:bg-gold/5 xl:px-3 xl:py-2 xl:text-center xl:text-lg">
                        ${booking.totalPrice.toLocaleString("es-AR")}
                      </div>
                    </div>
                    <div className="flex w-full flex-col items-center gap-1 text-xs text-muted-foreground xl:col-start-4 xl:items-start xl:justify-self-start">
                      <Badge variant="outline" className="border-gold/30 text-gold">
                        Pago · {paymentMethodLabel}
                      </Badge>
                      {booking.customer.receiptRequested && (
                        <Badge variant="outline" className="border-emerald-300 text-emerald-400">
                          Solicitó remito
                        </Badge>
                      )}
                      {booking.paymentAdjustmentMode &&
                        booking.paymentAdjustmentMode !== "none" && (
                          <Badge variant="outline" className="border-emerald-300 text-emerald-400">
                            {booking.paymentAdjustmentMode === "discount" ? "Descuento" : "Recargo"}{" "}
                            por pago · {booking.paymentAdjustmentPercent ?? 0}%
                          </Badge>
                        )}
                      {booking.couponCode && (
                        <Badge variant="outline" className="border-emerald-300 text-emerald-400">
                          Cupón {booking.couponCode} · −$
                          {(booking.couponDiscountAmount ?? 0).toLocaleString("es-AR")}
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={
                          refundNotAllowed
                            ? "border-red-300 text-red-300"
                            : "border-gold/30 text-gold"
                        }
                      >
                        {professionalCancellationNeedsRefund
                          ? "Devolución 100% por cancelación del profesional"
                          : refundNotAllowed
                            ? "Política devolución - No"
                            : `Política devolución - ${refundPercent}% - Hasta ${refundWindowMinutes} minutos`}
                      </Badge>
                      {booking.isTest && (
                        <Badge variant="outline" className="border-emerald-300 text-emerald-400">
                          Turno de prueba
                        </Badge>
                      )}
                      {(booking.status === "pending-payment" ||
                        booking.paymentStatus === "pending" ||
                        (isActiveBooking &&
                          booking.customer.paymentMethod === "efectivo" &&
                          booking.paymentStatus !== "approved")) && (
                        <Badge variant="outline" className="border-amber-300 text-amber-300">
                          Pago pendiente
                        </Badge>
                      )}
                      {booking.paymentReportDecision === "not-paid" && (
                        <Badge variant="outline" className="border-amber-300 text-amber-300">
                          Pago indicado como no recibido
                        </Badge>
                      )}
                      {booking.paymentReportedAt && booking.paymentStatus !== "approved" && (
                        <Badge variant="outline" className="border-amber-300 text-amber-300">
                          Cliente avisó que pagó
                        </Badge>
                      )}
                      {booking.paymentStatus === "approved" && (
                        <Badge variant="outline" className="border-emerald-300 text-emerald-400">
                          Pagado ·{" "}
                          {booking.customer.paymentMethod === "tarjeta o mercado pago"
                            ? "Tarjeta o Mercado Pago"
                            : booking.customer.paymentMethod === "transferencia"
                              ? "Transferencia Bancaria"
                              : "Efectivo"}
                        </Badge>
                      )}
                      {booking.paymentCancellationStatus === "requested" && (
                        <Badge variant="outline" className="border-amber-300 text-amber-300">
                          Devolución solicitada
                        </Badge>
                      )}
                      {booking.paymentCancellationStatus === "refunded" && (
                        <Badge variant="outline" className="border-emerald-300 text-emerald-400">
                          Devolución confirmada
                        </Badge>
                      )}
                      {booking.paymentCancellationStatus === "cancelled" && (
                        <Badge variant="outline" className="border-red-300 text-red-300">
                          Pago cancelado
                        </Badge>
                      )}
                      {booking.status === "completed" && (
                        <Badge variant="outline" className="border-emerald-300 text-emerald-400">
                          Asistió
                        </Badge>
                      )}
                      {booking.status === "no-show" && (
                        <Badge
                          variant="outline"
                          className="border-red-500/30 bg-red-500/10 text-red-300"
                        >
                          No asistió
                        </Badge>
                      )}
                      {booking.cancelledBy === "client" && (
                        <Badge
                          variant="outline"
                          className="border-red-500/30 bg-red-500/10 text-red-300"
                        >
                          Cancelado por el cliente
                        </Badge>
                      )}
                      {booking.cancelledBy === "professional" && (
                        <Badge
                          variant="outline"
                          className="border-red-500/30 bg-red-500/10 text-red-300"
                        >
                          Cancelado por el profesional
                        </Badge>
                      )}
                      {booking.status === "cancelled" && refundNotAllowed && (
                        <Badge variant="outline" className="border-red-300 text-red-300">
                          Devolución no permitida
                        </Badge>
                      )}
                    </div>
                    <div className="flex w-full flex-wrap justify-center gap-2 xl:col-start-5 xl:grid xl:grid-cols-3">
                      {booking.customer.receiptRequested && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-w-0 whitespace-normal px-2 text-center leading-tight"
                          onClick={() => setReceiptDialogBooking(booking)}
                        >
                          Adjuntar remito
                        </Button>
                      )}
                      {(booking.status !== "cancelled" || reviewCancelledClientPayment) && (
                        <>
                          {!booking.paymentCancellationStatus &&
                            booking.paymentStatus !== "approved" &&
                            (booking.status === "pending-payment" ||
                              booking.paymentStatus === "pending" ||
                              (booking.customer.paymentMethod === "efectivo" && isActiveBooking) ||
                              (booking.paymentReportedAt &&
                                booking.paymentStatus !== "approved")) && (
                              <Button
                                size="sm"
                                disabled={processingBookingId !== null}
                                onClick={() => openDialog(booking, "payment")}
                                className="min-w-0 whitespace-normal px-2 text-center leading-tight bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-60"
                              >
                                {booking.paymentReportedAt ? "Revisar pago" : "Indicar pago"}
                              </Button>
                            )}
                          {booking.status === "confirmed" &&
                            booking.paymentStatus === "approved" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-w-0 whitespace-normal px-2 text-center leading-tight"
                                onClick={() => openDialog(booking, "attendance")}
                              >
                                Indicar asistencia
                              </Button>
                            )}
                          {isActiveBooking &&
                            !appointmentAlreadyStarted &&
                            !booking.paymentCancellationStatus &&
                            booking.paymentStatus !== "approved" &&
                            !booking.paymentReportedAt && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-w-0 whitespace-normal px-2 text-center leading-tight"
                                onClick={() => openDialog(booking, "turno")}
                              >
                                Modificar turno
                              </Button>
                            )}
                          {isActiveBooking &&
                            !booking.paymentCancellationStatus &&
                            !appointmentAlreadyStarted &&
                            !hasUnresolvedPaymentReport(booking) && (
                              <Button
                                size="sm"
                                variant="destructive"
                                className={`min-w-0 whitespace-normal px-2 text-center leading-tight ${cancellingBookingId === booking.id ? "opacity-60" : ""}`}
                                disabled={cancellingBookingId !== null}
                                onClick={() => void cancelBooking(booking)}
                              >
                                {cancellingBookingId === booking.id
                                  ? "Cancelando turno..."
                                  : "Cancelar turno"}
                              </Button>
                            )}
                        </>
                      )}
                      {booking.paymentCancellationStatus === "requested" && (
                        <Button
                          size="sm"
                          className="min-w-0 whitespace-normal px-2 text-center leading-tight bg-gold text-primary-foreground hover:bg-gold-soft"
                          disabled={confirmingRefundId !== null}
                          onClick={() => setRefundDialogBooking(booking)}
                        >
                          Indicar devolución
                        </Button>
                      )}
                      {canArchiveBooking(booking) &&
                        (booking.status === "cancelled" ||
                          booking.status === "completed" ||
                          booking.status === "no-show") && (
                          <Button
                            size="sm"
                            variant="destructive"
                            className="min-w-0 whitespace-normal px-2 text-center leading-tight"
                            disabled={deletingBookingId !== null || deletingVisibleBookings}
                            onClick={() => void archiveTurn(booking)}
                          >
                            {deletingBookingId === booking.id
                              ? "Borrando turno..."
                              : "Borrar turno"}
                          </Button>
                        )}
                    </div>
                  </div>
                );
              })}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  Mostrando {(currentBookingPage - 1) * 15 + 1}–
                  {Math.min(currentBookingPage * 15, filteredVisibleBookings.length)} de{" "}
                  {filteredVisibleBookings.length} turnos
                </p>
                {totalBookingPages > 1 && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={currentBookingPage === 1}
                      onClick={() => setBookingPage(currentBookingPage - 1)}
                    >
                      Anterior
                    </Button>
                    <span className="self-center text-xs text-muted-foreground">
                      Página {currentBookingPage} de {totalBookingPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={currentBookingPage === totalBookingPages}
                      onClick={() => setBookingPage(currentBookingPage + 1)}
                    >
                      Siguiente
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <Dialog
          open={refundDialogBooking !== null}
          onOpenChange={(open) => {
            if (!open && confirmingRefundId === null) setRefundDialogBooking(null);
          }}
        >
          <DialogContent className="gold-scrollbar max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {refundDialogBooking?.paymentCancellationStatus === "requested"
                  ? "Confirmar devolución"
                  : "Datos de la devolución"}
              </DialogTitle>
              <DialogDescription>
                {refundDialogBooking?.paymentCancellationStatus === "requested"
                  ? refundDialogBooking.customer.paymentMethod === "tarjeta o mercado pago"
                    ? "Gestioná la devolución por Mercado Pago o tarjeta. El CBU/alias informado es una alternativa por si hay algún inconveniente; confirmá cuando la devolución se haya realizado."
                    : "Revisá el importe y los datos de devolución. Confirmá cuando la devolución se haya realizado."
                  : "El turno ya está cancelado y su horario disponible."}
              </DialogDescription>
            </DialogHeader>
            {refundDialogBooking && (
              <div className="space-y-2 rounded-xl border border-gold/30 bg-gold/5 p-4 text-sm">
                <p>
                  Cliente:{" "}
                  <span className="font-medium text-foreground">
                    {refundDialogBooking.customer.fullName}
                  </span>
                </p>
                <p>
                  Importe a devolver:{" "}
                  <span className="font-semibold text-gold">
                    $
                    {(
                      refundDialogBooking.refundAmount ?? refundDialogBooking.totalPrice
                    ).toLocaleString("es-AR")}
                  </span>
                </p>
                {refundDialogBooking.customer.paymentMethod === "tarjeta o mercado pago" && (
                  <p className="text-muted-foreground">
                    Devolución alternativa: usar el CBU o alias solo si no se puede completar por
                    Mercado Pago o tarjeta.
                  </p>
                )}
                {(refundDialogBooking.refundDestination || refundDialogBooking.refundCbu) && (
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 break-all">
                      {refundDialogBooking.refundDestinationType === "alias" ? "Alias" : "CBU"}:{" "}
                      <span className="font-mono font-semibold text-foreground">
                        {refundDialogBooking.refundDestination ?? refundDialogBooking.refundCbu}
                      </span>
                    </p>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 shrink-0"
                      aria-label={`Copiar ${refundDialogBooking.refundDestinationType === "alias" ? "alias" : "CBU"}`}
                      title={`Copiar ${refundDialogBooking.refundDestinationType === "alias" ? "alias" : "CBU"}`}
                      onClick={() => void copyRefundDestination(refundDialogBooking)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            )}
            <DialogFooter className="flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                disabled={confirmingRefundId !== null}
                onClick={() => setRefundDialogBooking(null)}
              >
                {refundDialogBooking?.paymentCancellationStatus === "requested"
                  ? "Volver"
                  : "Cerrar"}
              </Button>
              {refundDialogBooking?.paymentCancellationStatus === "requested" && (
                <Button
                  type="button"
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                  disabled={confirmingRefundId !== null}
                  onClick={() => void confirmRefund(refundDialogBooking)}
                >
                  {confirmingRefundId === refundDialogBooking.id
                    ? "Confirmando…"
                    : "Confirmar devolución"}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={receiptDialogBooking !== null}
          onOpenChange={(open) => {
            if (!open && uploadingReceiptId === null) setReceiptDialogBooking(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Remito de la reserva</DialogTitle>
              <DialogDescription>
                {receiptDialogBooking
                  ? `Reserva de ${receiptDialogBooking.customer.fullName}. Podés generar el remito o adjuntar un PDF desde tu dispositivo.`
                  : ""}
              </DialogDescription>
            </DialogHeader>
            {receiptDialogBooking?.receiptAttached && (
              <p className="rounded-lg border border-emerald-300/30 bg-emerald-300/5 p-3 text-sm text-emerald-300">
                Remito adjunto: {receiptDialogBooking.receiptFileName}
              </p>
            )}
            <input
              ref={receiptFileInput}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(event) => void attachReceipt(event)}
            />
            <DialogFooter className="flex-col gap-2 sm:flex-row">
              <Button asChild variant="outline">
                <a
                  href="https://manda-remito.vercel.app/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Generar remito
                </a>
              </Button>
              <Button
                type="button"
                className="bg-gold text-primary-foreground hover:bg-gold-soft"
                disabled={uploadingReceiptId !== null}
                onClick={() => receiptFileInput.current?.click()}
              >
                {uploadingReceiptId === receiptDialogBooking?.id
                  ? "Adjuntando…"
                  : "Adjuntar remito"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={uploadingReceiptId !== null}
                onClick={() => setReceiptDialogBooking(null)}
              >
                Cerrar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={archiveDialogOpen} onOpenChange={setArchiveDialogOpen}>
          <DialogContent className="gold-scrollbar archive-dialog-scrollbar max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Turnos borrados/antiguos</DialogTitle>
              <DialogDescription>
                Turnos archivados manualmente o antiguos. Podés restaurarlos o borrarlos
                definitivamente del listado.
              </DialogDescription>
            </DialogHeader>
            {archivedBookings.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Restaurar o borrar todos los turnos archivados, aunque haya una búsqueda activa.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={
                      restoringAllArchivedBookings ||
                      restoringBookingId !== null ||
                      deletingAllArchivedBookings
                    }
                    onClick={() => void restoreAllArchivedTurns()}
                  >
                    {restoringAllArchivedBookings ? "Restaurando…" : "Restaurar todos"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={
                      restoringAllArchivedBookings ||
                      deletingAllArchivedBookings ||
                      permanentlyDeletingBookingId !== null
                    }
                    onClick={() => void permanentlyDeleteAllArchivedTurns()}
                  >
                    {deletingAllArchivedBookings ? "Borrando…" : "Borrar todos"}
                  </Button>
                </div>
              </div>
            )}
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={archiveSearch}
                onChange={(event) => {
                  setArchiveSearch(event.target.value);
                  setArchivedBookingPage(1);
                }}
                placeholder="Buscar en los turnos archivados…"
                className="pl-9"
                aria-label="Buscar turnos archivados"
              />
            </label>
            {!filteredArchivedBookings.length ? (
              <p className="py-5 text-center text-sm text-muted-foreground">
                {archivedBookings.length
                  ? "No encontramos turnos con esa búsqueda."
                  : "Todavía no hay turnos archivados."}
              </p>
            ) : (
              <div className="space-y-2">
                {paginatedArchivedBookings.map((booking) => {
                  const professional = getBarber(booking.barberId);
                  const services = booking.serviceIds
                    .map((id) => getProfessionalService(booking.barberId, id)?.name)
                    .filter(Boolean)
                    .join(", ");
                  const appointmentDate = parseISO(`${booking.date}T${booking.time}`);
                  const paymentMethod =
                    booking.customer.paymentMethod === "transferencia"
                      ? "Transferencia bancaria"
                      : booking.customer.paymentMethod === "tarjeta o mercado pago"
                        ? "Tarjeta o Mercado Pago"
                        : booking.customer.paymentMethod === "efectivo"
                          ? "Efectivo"
                          : "No especificado";
                  return (
                    <article
                      key={booking.id}
                      id={`archived-booking-${booking.id}`}
                      className={`rounded-xl border p-3 text-sm transition-colors duration-300 ${highlightedBookingId === booking.id ? "border-gold bg-gold/20 ring-2 ring-gold/70" : "border-border bg-card"}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 font-semibold">
                          {booking.customer.fullName} · {professional?.name ?? "Profesional"}
                        </p>
                        <Badge variant="outline" className="shrink-0 border-gold/40 text-gold">
                          {getBookingArchiveLabel(booking, currentTime, "admin")}
                        </Badge>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <div className="min-w-0 space-y-1 text-muted-foreground">
                          <p>
                            {services || "Servicio"} ·{" "}
                            {format(appointmentDate, "EEEE d 'de' MMMM, yyyy", { locale: es })} ·{" "}
                            {booking.time}
                          </p>
                          <p>
                            Pago: {paymentMethod} · ${booking.totalPrice.toLocaleString("es-AR")}
                          </p>
                        </div>
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={
                              restoringBookingId !== null ||
                              restoringAllArchivedBookings ||
                              deletingAllArchivedBookings
                            }
                            onClick={() => void restoreTurn(booking)}
                          >
                            {restoringBookingId === booking.id ? "Restaurando…" : "Restaurar"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={
                              permanentlyDeletingBookingId !== null ||
                              restoringAllArchivedBookings ||
                              deletingAllArchivedBookings ||
                              !canDeleteBooking(booking)
                            }
                            onClick={() => void permanentlyDeleteTurn(booking)}
                          >
                            {permanentlyDeletingBookingId === booking.id
                              ? "Borrando…"
                              : "Borrar turno"}
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    Mostrando {(currentArchivedBookingPage - 1) * 15 + 1}–
                    {Math.min(currentArchivedBookingPage * 15, filteredArchivedBookings.length)} de{" "}
                    {filteredArchivedBookings.length} turnos archivados
                  </p>
                  {totalArchivedBookingPages > 1 && (
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentArchivedBookingPage === 1}
                        onClick={() => setArchivedBookingPage(currentArchivedBookingPage - 1)}
                      >
                        Anterior
                      </Button>
                      <span className="self-center text-xs text-muted-foreground">
                        Página {currentArchivedBookingPage} de {totalArchivedBookingPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentArchivedBookingPage === totalArchivedBookingPages}
                        onClick={() => setArchivedBookingPage(currentArchivedBookingPage + 1)}
                      >
                        Siguiente
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setArchiveDialogOpen(false)}>
                Cerrar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={dialogOpen}
          onOpenChange={(open) => (open ? setDialogOpen(true) : closeDialog())}
        >
          <DialogContent className="gold-scrollbar mobile-dialog-scrollbar-hidden max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editMode === "attendance"
                  ? "Asistencia"
                  : editMode === "turno"
                    ? "Modificar turno"
                    : editMode === "payment"
                      ? "Indicar pago"
                      : ""}
              </DialogTitle>
              <DialogDescription>
                {editMode === "attendance"
                  ? "Seleccioná si el cliente asistió al turno."
                  : editMode === "turno"
                    ? "Modificá profesional, servicio y horario."
                    : editMode === "payment"
                      ? "¿El cliente envió el pago del turno?"
                      : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {editMode === "attendance" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Button
                    disabled={processingBookingId !== null}
                    className="bg-emerald-500 text-white disabled:opacity-60"
                    onClick={() =>
                      selectedBooking &&
                      void updateBooking(
                        selectedBooking.id,
                        { status: "completed" },
                        "Asistencia registrada",
                      )
                    }
                  >
                    {processingBookingId === selectedBooking?.id &&
                    processingBookingStatus === "completed"
                      ? "Procesando..."
                      : "Sí asistió"}
                  </Button>
                  <Button
                    disabled={processingBookingId !== null}
                    className="border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                    onClick={() =>
                      selectedBooking &&
                      void updateBooking(
                        selectedBooking.id,
                        { status: "no-show" },
                        "Turno indicado como no asistió",
                      )
                    }
                  >
                    {processingBookingId === selectedBooking?.id &&
                    processingBookingStatus === "no-show"
                      ? "Procesando..."
                      : "No asistió"}
                  </Button>
                </div>
              )}
              {editMode === "payment" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Button
                    disabled={processingBookingId !== null}
                    className="bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-60"
                    onClick={() =>
                      selectedBooking &&
                      void updateBooking(
                        selectedBooking.id,
                        selectedBooking.paymentReportedAt ||
                          selectedBooking.paymentReportDecision === "not-paid"
                          ? { paymentReportDecision: "paid" }
                          : { status: "confirmed", paymentStatus: "approved" },
                        "Pago confirmado",
                      )
                    }
                  >
                    {processingBookingId === selectedBooking?.id ? "Procesando..." : "Sí pagó"}
                  </Button>
                  <Button
                    disabled={processingBookingId !== null}
                    className="border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                    onClick={() =>
                      selectedBooking &&
                      void updateBooking(
                        selectedBooking.id,
                        selectedBooking.paymentReportedAt
                          ? { paymentReportDecision: "not-paid" }
                          : { status: "cancelled" },
                        selectedBooking.paymentReportedAt
                          ? selectedBooking.status === "cancelled" &&
                            selectedBooking.cancelledBy === "client" &&
                            selectedBooking.clientCancellationRefundEligible === true
                            ? "Pago indicado como no recibido; el cliente debe confirmar la información antes de borrar."
                            : "Pago indicado como no recibido; el turno quedó cancelado y el horario fue liberado."
                          : "Pago no recibido; turno cancelado y horario liberado",
                      )
                    }
                  >
                    {processingBookingId === selectedBooking?.id ? "Procesando..." : "No pagó"}
                  </Button>
                </div>
              )}
              {editMode === "turno" && (
                <div className="grid gap-4">
                  <label className="block text-sm text-muted-foreground">
                    <span className="flex items-center gap-2">
                      <UserRound className="h-4 w-4 text-gold" />
                      Profesional
                    </span>
                    <Select
                      value={editedProfessionalId}
                      onValueChange={(value) => {
                        const nextProfessional = professionals.find((item) => item.id === value);
                        setEditedProfessionalId(value);
                        setEditedServiceIds(
                          nextProfessional?.services[0] ? [nextProfessional.services[0].id] : [],
                        );
                        setEditedDate("");
                        setEditedTime("");
                      }}
                    >
                      <SelectTrigger className="mt-2 bg-background text-white data-placeholder:text-white">
                        <SelectValue placeholder="Seleccionar profesional" />
                      </SelectTrigger>
                      <SelectContent className="gold-scrollbar max-h-60">
                        {professionals.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name} — {item.specialty}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                  <div className="space-y-2">
                    <span className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Scissors className="h-4 w-4 text-gold" />
                      Servicios
                    </span>
                    {editedServiceIds.map((serviceId, index) => (
                      <div key={`${index}-${serviceId}`} className="flex items-center gap-2">
                        <Select
                          value={serviceId}
                          onValueChange={(value) => {
                            setEditedServiceIds((current) =>
                              current.map((id, itemIndex) => (itemIndex === index ? value : id)),
                            );
                            setEditedTime("");
                          }}
                        >
                          <SelectTrigger
                            aria-label={`Servicio ${index + 1}`}
                            className="min-w-0 flex-1"
                          >
                            <SelectValue placeholder="Seleccionar servicio" />
                          </SelectTrigger>
                          <SelectContent className="gold-scrollbar max-h-60">
                            {(editedProfessional?.services ?? [])
                              .filter(
                                (service) =>
                                  service.id === serviceId ||
                                  !editedServiceIds.includes(service.id),
                              )
                              .map((service) => (
                                <SelectItem key={service.id} value={service.id}>
                                  {service.name} ·{" "}
                                  {service.isFullDay
                                    ? "Día completo"
                                    : formatDuration(service.duration)}{" "}
                                  · ${service.price.toLocaleString("es-AR")}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                        {editedServiceIds.length > 1 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label={`Quitar servicio ${index + 1}`}
                            onClick={() => {
                              setEditedServiceIds((current) =>
                                current.filter((_, itemIndex) => itemIndex !== index),
                              );
                              setEditedTime("");
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        !editedProfessional ||
                        editedServiceIds.length >= (editedProfessional?.services.length ?? 0)
                      }
                      onClick={() => {
                        const nextService = editedProfessional?.services.find(
                          (service) => !editedServiceIds.includes(service.id),
                        );
                        if (nextService)
                          setEditedServiceIds((current) => [...current, nextService.id]);
                        setEditedTime("");
                      }}
                    >
                      <Plus className="mr-1 h-4 w-4" />
                      Agregar servicio
                    </Button>
                    {editedServices.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Duración total: {editedDuration} min · Total:{" "}
                        <span className="font-semibold text-gold">
                          ${editedTotalPrice.toLocaleString("es-AR")}
                        </span>
                      </p>
                    )}
                  </div>
                  <div className="block space-y-2 text-sm text-muted-foreground">
                    <span className="flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 text-gold" />
                      Fecha
                    </span>
                    <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full justify-between font-normal text-white hover:text-white disabled:opacity-100 disabled:text-white"
                          disabled={!editedProfessional || !editedServices.length}
                        >
                          <span>
                            {editedDate
                              ? format(parseISO(`${editedDate}T12:00:00`), "dd/MM/yyyy", {
                                  locale: es,
                                })
                              : "Seleccionar fecha"}
                          </span>
                          <CalendarDays className="h-4 w-4 text-gold" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="gold-scrollbar w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          locale={es}
                          selected={editedDate ? parseISO(`${editedDate}T12:00:00`) : undefined}
                          onSelect={(date) => {
                            setEditedDate(date ? format(date, "yyyy-MM-dd") : "");
                            setEditedTime("");
                            setDatePickerOpen(false);
                          }}
                          disabled={(date) =>
                            format(date, "yyyy-MM-dd") < format(new Date(), "yyyy-MM-dd") ||
                            !editedProfessional ||
                            !isProfessionalAvailableOnDate(editedProfessional, date)
                          }
                          initialFocus
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                  <label className="block text-sm text-muted-foreground">
                    <span className="flex items-center gap-2">
                      <Clock3 className="h-4 w-4 text-gold" />
                      Horario
                    </span>
                    <Select
                      value={editedTime}
                      onValueChange={setEditedTime}
                      disabled={!editedDate || !editedServices.length}
                    >
                      <SelectTrigger className="mt-2 bg-background text-white data-placeholder:text-white disabled:opacity-100 disabled:text-white">
                        <SelectValue placeholder="Seleccionar hora" />
                      </SelectTrigger>
                      <SelectContent className="gold-scrollbar max-h-60">
                        {availableSlots.map((slot) => (
                          <SelectItem key={slot.time} value={slot.time}>
                            {slot.time} · {slot.available}{" "}
                            {slot.available === 1 ? "turno disponible" : "turnos disponibles"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {editedDate && editedServices.length > 0 && availableSlots.length === 0 && (
                      <span className="mt-1 block text-xs">
                        No hay horarios disponibles para los servicios seleccionados.
                      </span>
                    )}
                  </label>
                </div>
              )}
            </div>
            {editMode === "turno" && (
              <DialogFooter>
                <Button variant="outline" disabled={savingEdit} onClick={closeDialog}>
                  Cancelar
                </Button>
                <Button
                  className="bg-gold text-primary-foreground hover:bg-gold-soft"
                  disabled={savingEdit}
                  onClick={() => void saveBookingEdit()}
                >
                  {savingEdit ? "Procesando..." : "Guardar cambios"}
                </Button>
              </DialogFooter>
            )}
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
