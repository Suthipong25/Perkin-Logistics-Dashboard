import type { TransportRecord } from "@/types/dashboard";
import { fetchTransportFromPostgres, upsertTransportToPostgres } from "@/lib/db";
import { getTransport } from "@/lib/data-store";
import { syncTransportToLocalMirror } from "@/lib/upload-sync-helpers";
import { mirrorToLocalFile, preferDatabase, type ReadResult } from "./storage";

export const transportRepository = {
  async list(): Promise<ReadResult<TransportRecord[]>> {
    return preferDatabase(await fetchTransportFromPostgres(), getTransport);
  },

  upsert(trips: TransportRecord[]) {
    return upsertTransportToPostgres(trips);
  },

  mirrorToFile(trips: TransportRecord[], options?: { createSnapshot?: boolean }): Promise<void> {
    return mirrorToLocalFile("transport", () => syncTransportToLocalMirror(trips, options));
  },
};
