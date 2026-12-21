import { createServerFn } from "@tanstack/react-start";
import type { PublicStoreLandingData } from "../../api/data.js";

export const loadPublicStoreLanding = createServerFn({ method: "GET" })
  .validator((data: { storeCode: string }) => data)
  .handler(async ({ data }) => {
    const { getPublicStoreLandingData } = await import("../../api/data.js");
    return getPublicStoreLandingData(data.storeCode);
  });
