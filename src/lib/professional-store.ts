import { format, getDay, parseISO } from "date-fns";
import {
  getCloudRecords,
  getCurrentStoreCode,
  isCloudInitialized,
  persistCloudCollection,
} from "./cloud-sync";

export interface ProfessionalService {
  id: string;
  name: string;
  duration: number;
  price: number;
  isFullDay?: boolean;
  usesRanges?: boolean;
  ranges?: ProfessionalServiceTimeRange[];
  weeklyRanges?: ProfessionalServiceWeeklyRanges[];
  dateRanges?: ProfessionalServiceDateRanges[];
}

function professionalServiceUsesRanges(service: ProfessionalService) {
  return (
    service.usesRanges ??
    Boolean(service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length)
  );
}

function configuredServiceRangesForDate(service: ProfessionalService, date: Date) {
  if (!professionalServiceUsesRanges(service)) return undefined;
  const dateOverride = service.dateRanges?.find(
    (entry) => entry.date === format(date, "yyyy-MM-dd"),
  );
  const weeklyOverride = service.weeklyRanges?.find((entry) => entry.dayOfWeek === getDay(date));
  const legacyRanges =
    service.ranges?.length && !service.weeklyRanges?.length && !service.dateRanges?.length
      ? service.ranges
      : undefined;
  return dateOverride?.ranges ?? weeklyOverride?.ranges ?? legacyRanges;
}

function minutesToTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function getProfessionalServiceAvailabilityModes(service: ProfessionalService) {
  const usesRanges = professionalServiceUsesRanges(service);
  const hasCustomRanges =
    usesRanges &&
    Boolean(
      service.ranges?.length ||
      service.weeklyRanges?.some((entry) => entry.ranges.length > 0) ||
      service.dateRanges?.some((entry) => entry.ranges.length > 0),
    );
  const hasFullDayAvailability = usesRanges
    ? Boolean(
        service.weeklyRanges?.some((entry) => entry.ranges.length === 0) ||
        service.dateRanges?.some((entry) => entry.ranges.length === 0),
      )
    : Boolean(service.isFullDay);

  return { hasFullDayAvailability, hasCustomRanges, usesRanges };
}

export function getProfessionalServiceAvailabilityLabel(service: ProfessionalService) {
  const { hasFullDayAvailability, hasCustomRanges } =
    getProfessionalServiceAvailabilityModes(service);
  const labels = [];
  if (hasFullDayAvailability) labels.push("Día completo");
  if (hasCustomRanges) labels.push("1 turno por rango");
  return labels.length > 0 ? labels.join(" / ") : formatDuration(service.duration);
}

export interface ProfessionalServiceTimeRange {
  start: string;
  end: string;
}

export interface ProfessionalServiceWeeklyRanges {
  dayOfWeek: number;
  ranges: ProfessionalServiceTimeRange[];
}

export interface ProfessionalServiceDateRanges {
  date: string;
  ranges: ProfessionalServiceTimeRange[];
}

export function getProfessionalServiceRangesError(
  ranges: ProfessionalServiceTimeRange[],
): string | null {
  if (ranges.length < 2) return "Agregá al menos dos rangos o quitá el único rango configurado.";

  const parsedRanges = ranges.map((range) => {
    const startMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(range.start);
    const endMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(range.end);
    if (!startMatch || !endMatch) return null;

    return {
      start: Number(startMatch[1]) * 60 + Number(startMatch[2]),
      end: Number(endMatch[1]) * 60 + Number(endMatch[2]),
    };
  });

  if (parsedRanges.some((range) => !range || range.start >= range.end))
    return "Cada rango debe tener una hora de inicio anterior a la hora de fin.";

  const sortedRanges = parsedRanges
    .filter((range): range is { start: number; end: number } => range !== null)
    .sort((a, b) => a.start - b.start);
  if (sortedRanges.some((range, index) => index > 0 && range.start < sortedRanges[index - 1].end))
    return "Los rangos no pueden superponerse. Ajustá los horarios para que no se crucen.";

  return null;
}

export interface ProfessionalScheduleDate {
  date: string; // yyyy-MM-dd
  start: string;
  end: string;
  closed?: boolean;
  capacity?: number;
}

export interface ProfessionalWeeklySchedule {
  dayOfWeek: number; // 0 = Sunday, 6 = Saturday
  closed: boolean;
  start: string;
  end: string;
  capacity?: number;
}

export function getScheduleForDate(professional: Professional, date: Date) {
  const target = format(date, "yyyy-MM-dd");
  const override = professional.scheduleDates?.find((entry) => entry.date === target);
  const weekly = professional.weeklySchedule?.find((entry) => entry.dayOfWeek === getDay(date));
  if (override) return { ...override, capacity: override.capacity ?? weekly?.capacity ?? 1 };
  if (professional.weeklySchedule?.length) {
    return {
      date: target,
      start: weekly?.start ?? "",
      end: weekly?.end ?? "",
      closed: !weekly || weekly.closed,
      capacity: weekly?.capacity ?? 1,
    };
  }
  return undefined;
}

export function hasScheduleConfiguration(professional: Professional) {
  return Boolean(professional.weeklySchedule?.length || professional.scheduleDates?.length);
}

export function isProfessionalAvailableOnDate(professional: Professional, date: Date) {
  const schedule = getScheduleForDate(professional, date);
  if (schedule) return !schedule.closed && generateSlotsFromSchedule(schedule).length > 0;
  if (hasScheduleConfiguration(professional)) return false;
  return professional.availableSlots.length > 0;
}

export function getUpcomingScheduleDates(professional: Professional) {
  const today = new Date();
  return (professional.scheduleDates ?? [])
    .map((entry) => ({
      ...entry,
      parsed: parseISO(entry.date),
    }))
    .filter((entry) => !Number.isNaN(entry.parsed.getTime()) && entry.parsed >= today)
    .sort((a, b) => a.parsed.getTime() - b.parsed.getTime());
}

export function generateSlotsFromSchedule(scheduleDay: ProfessionalScheduleDate) {
  const startMatch = scheduleDay.start.match(/^(\d{2}):(\d{2})$/);
  const endMatch = scheduleDay.end.match(/^(\d{2}):(\d{2})$/);
  if (!startMatch || !endMatch) return [];

  let current = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const end = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  if (current >= end) return [];

  const slots: string[] = [];
  while (current + 15 <= end) {
    slots.push(
      `${String(Math.floor(current / 60)).padStart(2, "0")}:${String(current % 60).padStart(2, "0")}`,
    );
    current += 15;
  }
  return slots;
}

export function getAvailableSlotsForDate(professional: Professional, date: Date) {
  const scheduleDay = getScheduleForDate(professional, date);
  if (scheduleDay) {
    return scheduleDay.closed ? [] : generateSlotsFromSchedule(scheduleDay);
  }
  return professional.availableSlots;
}

export function getProfessionalDayWindow(professional: Professional, date: Date) {
  const schedule = getScheduleForDate(professional, date);
  if (schedule) {
    if (schedule.closed) return undefined;
    const startMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(schedule.start);
    const endMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(schedule.end);
    if (!startMatch || !endMatch) return undefined;
    const startMinute = Number(startMatch[1]) * 60 + Number(startMatch[2]);
    const endMinute = Number(endMatch[1]) * 60 + Number(endMatch[2]);
    if (endMinute <= startMinute) return undefined;
    return { start: schedule.start, end: schedule.end, duration: endMinute - startMinute };
  }

  if (hasScheduleConfiguration(professional)) return undefined;
  const sortedSlots = professional.availableSlots
    .filter((slot) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(slot))
    .slice()
    .sort();
  if (sortedSlots.length === 0) return undefined;
  const start = sortedSlots[0];
  const [lastHours, lastMinutes] = sortedSlots[sortedSlots.length - 1].split(":").map(Number);
  const [startHours, startMinutes] = start.split(":").map(Number);
  const startMinute = startHours * 60 + startMinutes;
  const endMinute = lastHours * 60 + lastMinutes + 15;
  if (endMinute <= startMinute || endMinute > 24 * 60) return undefined;
  return {
    start,
    end: `${String(Math.floor(endMinute / 60)).padStart(2, "0")}:${String(endMinute % 60).padStart(2, "0")}`,
    duration: endMinute - startMinute,
  };
}

export function getServiceRangesForDate(
  professional: Professional,
  date: Date,
  serviceId: string,
): ProfessionalServiceTimeRange[] {
  const service = professional.services.find((item) => item.id === serviceId);
  if (!service) return [];
  const usesRanges = professionalServiceUsesRanges(service);
  if (!service.isFullDay && !usesRanges) return [];

  const dayWindow = getProfessionalDayWindow(professional, date);
  if (!dayWindow) return [];

  const configuredRanges = configuredServiceRangesForDate(service, date);
  const ranges = configuredRanges?.length ? configuredRanges : [dayWindow];
  if (configuredRanges?.length && getProfessionalServiceRangesError(configuredRanges)) return [];
  const startOfDay = Number(dayWindow.start.slice(0, 2)) * 60 + Number(dayWindow.start.slice(3, 5));
  const endOfDay = Number(dayWindow.end.slice(0, 2)) * 60 + Number(dayWindow.end.slice(3, 5));

  return ranges.flatMap((range) => {
    const startMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(range.start);
    const endMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(range.end);
    if (!startMatch || !endMatch) return [];
    const start = Math.max(Number(startMatch[1]) * 60 + Number(startMatch[2]), startOfDay);
    const end = Math.min(Number(endMatch[1]) * 60 + Number(endMatch[2]), endOfDay);
    if (start >= end) return [];
    return [{ start: minutesToTime(start), end: minutesToTime(end) }];
  });
}

export function isServiceFullDayForDate(professional: Professional, date: Date, serviceId: string) {
  const service = professional.services.find((item) => item.id === serviceId);
  if (!service) return false;

  const usesRanges = professionalServiceUsesRanges(service);
  if (!usesRanges) return Boolean(service.isFullDay);

  const configuredRanges = configuredServiceRangesForDate(service, date);
  return !configuredRanges?.length;
}

export function hasConfiguredServiceRangesForDate(
  professional: Professional,
  date: Date,
  serviceId: string,
) {
  const service = professional.services.find((item) => item.id === serviceId);
  if (!service) return false;
  const configuredRanges = configuredServiceRangesForDate(service, date);
  return Boolean(configuredRanges?.length);
}

export function getServiceDurationForDate(
  professional: Professional,
  date: Date,
  serviceIds: string[],
  time = "",
) {
  const services = professional.services.filter((service) => serviceIds.includes(service.id));
  const rangeService = services.find(
    (service) =>
      service.isFullDay ||
      (service.usesRanges ??
        Boolean(
          service.ranges?.length || service.weeklyRanges?.length || service.dateRanges?.length,
        )),
  );
  if (rangeService) {
    if (services.length !== 1) return 0;
    const range = getServiceRangesForDate(professional, date, rangeService.id).find(
      (item) => item.start === time,
    );
    if (!range) return 0;
    const start = Number(range.start.slice(0, 2)) * 60 + Number(range.start.slice(3, 5));
    const end = Number(range.end.slice(0, 2)) * 60 + Number(range.end.slice(3, 5));
    return end - start;
  }
  return services.reduce((total, service) => total + service.duration, 0);
}

export function formatDuration(duration: number) {
  const hours = Math.floor(duration / 60);
  const minutes = duration % 60;
  if (hours > 0 && minutes > 0) return `${hours} h ${minutes} min`;
  if (hours > 0) return `${hours} h`;
  return `${minutes} min`;
}

export function formatBookingDuration(duration: number) {
  return formatDuration(duration).replace(/ h\b/g, " hs");
}

export function getAvailableSlotCapacities(
  professional: Professional,
  date: Date,
  duration: number,
  bookings: Array<
    Pick<
      BookingAvailabilityRecord,
      "id" | "storeCode" | "barberId" | "date" | "time" | "duration" | "status"
    >
  >,
  excludedBookingId: string,
  storeCode?: string,
  serviceRanges?: ProfessionalServiceTimeRange[],
) {
  const schedule = getScheduleForDate(professional, date);
  const dateSlots = serviceRanges
    ? serviceRanges.map((range) => range.start)
    : getAvailableSlotsForDate(professional, date);
  const capacity = serviceRanges ? 1 : (schedule?.capacity ?? 1);
  const targetDate = format(date, "yyyy-MM-dd");
  const relevantBookings = bookings.filter(
    (booking) =>
      booking.id !== excludedBookingId &&
      booking.date === targetDate &&
      booking.barberId === professional.id &&
      (!storeCode || booking.storeCode === storeCode) &&
      booking.status !== "cancelled",
  );
  const scheduleEnd = schedule
    ? Number(schedule.end.slice(0, 2)) * 60 + Number(schedule.end.slice(3, 5))
    : null;

  return dateSlots.flatMap((time) => {
    const serviceRange = serviceRanges?.find((range) => range.start === time);
    const slotDuration = serviceRange
      ? Number(serviceRange.end.slice(0, 2)) * 60 +
        Number(serviceRange.end.slice(3, 5)) -
        (Number(serviceRange.start.slice(0, 2)) * 60 + Number(serviceRange.start.slice(3, 5)))
      : duration;
    if (slotDuration <= 0) return [];
    const [hours, minutes] = time.split(":").map(Number);
    const start = hours * 60 + minutes;
    const end = start + slotDuration;
    if (scheduleEnd !== null && end > scheduleEnd) return [];
    let available = capacity;
    for (let minute = start; minute < end; minute += 15) {
      const segment = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
      if (!schedule && !serviceRanges && !dateSlots.includes(segment)) return [];
      const overlapping = relevantBookings.filter((booking) => {
        const [bookingHours, bookingMinutes] = booking.time.split(":").map(Number);
        const bookingStart = bookingHours * 60 + bookingMinutes;
        return minute < bookingStart + booking.duration && bookingStart < minute + 15;
      }).length;
      available = Math.min(available, capacity - overlapping);
      if (available <= 0) return [];
    }
    return [{ time, available }];
  });
}

type BookingAvailabilityRecord = {
  id: string;
  storeCode?: string;
  barberId: string;
  date: string;
  time: string;
  duration: number;
  status: string;
};

export interface Professional {
  id: string;
  storeCode?: string;
  name: string;
  specialty: string;
  address?: string;
  availableSlots: string[];
  services: ProfessionalService[];
  scheduleDates?: ProfessionalScheduleDate[];
  weeklySchedule?: ProfessionalWeeklySchedule[];
  isTest?: boolean;
}

function read(): Professional[] {
  if (isCloudInitialized()) return getCloudRecords("professionals");
  return [];
}

async function write(list: Professional[]) {
  await persistCloudCollection("professionals", list);
  window.dispatchEvent(new Event("professionals:changed"));
}

export const professionalStore = {
  all(): Professional[] {
    return read();
  },
  async add(professional: Omit<Professional, "id">) {
    const list = read();
    const existingIds = new Set(list.map((p) => p.id));
    let id =
      professional.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || crypto.randomUUID();
    if (existingIds.has(id)) {
      id = crypto.randomUUID();
    }
    const newProfessional: Professional = { id, storeCode: getCurrentStoreCode(), ...professional };
    await write([...list.filter((p) => p.id !== id), newProfessional]);
    return newProfessional;
  },
  async update(id: string, patch: Partial<Omit<Professional, "id">>) {
    const list = read();
    if (!list.some((professional) => professional.id === id))
      throw new Error("No encontramos ese profesional.");
    await write(list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  },
  async remove(id: string) {
    await write(read().filter((p) => p.id !== id));
  },
  get(id: string) {
    return this.all().find((p) => p.id === id);
  },
};

export function getProfessional(id: string) {
  return professionalStore.get(id);
}

export function getProfessionalService(professionalId: string, serviceId: string) {
  const professional = getProfessional(professionalId);
  return professional?.services.find((s) => s.id === serviceId);
}

export function getProfessionalServiceList(professionalId: string) {
  return getProfessional(professionalId)?.services ?? [];
}
