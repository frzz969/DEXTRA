import { LoadingSkeleton } from "@/components/states";

/* Kerangka muat tingkat segmen (app): menaungi halaman anak yang belum punya
 * loading.tsx sendiri. Halaman dengan loading.tsx sendiri tetap memakainya. */
export default function Loading() {
  return <LoadingSkeleton lines={5} />;
}
