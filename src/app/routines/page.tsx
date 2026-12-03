import Routines from "@/components/Routines";
import { getDashboardData } from "@/lib/source";

export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await getDashboardData();
  // Snapshots pushed before the tab existed have no routinesTab; the page says so instead of crashing.
  return <Routines tab={data.snapshot?.routinesTab ?? null} generatedAt={data.generatedAt} source={data.source} />;
}
