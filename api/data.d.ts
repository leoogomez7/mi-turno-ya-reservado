export type PublicStoreLandingData = {
  store: {
    code: string;
    name: string;
    logo: string;
    settings: {
      address: string;
      description: string;
      googleMapsUrl: string;
      googleReviewUrl: string;
      googleRating: number | null;
      googleReviewCount: number;
      coverImage: string;
      whatsapp: string;
      instagram: string;
    };
  };
  professionals: Array<{
    id: string;
    name: string;
    specialty: string;
    services: Array<{
      id: string;
      name: string;
      duration: number;
      price: number;
      isFullDay: boolean;
      usesRanges?: boolean;
      ranges?: Array<{ start: string; end: string }>;
      weeklyRanges?: Array<{
        dayOfWeek: number;
        ranges: Array<{ start: string; end: string }>;
      }>;
      dateRanges?: Array<{
        date: string;
        ranges: Array<{ start: string; end: string }>;
      }>;
    }>;
  }>;
};

export function getPublicStoreLandingData(
  storeCode: string,
): Promise<PublicStoreLandingData | null>;
