import NewlyUp from "@/components/NewlyUp";
import { getDashboardData } from "@/lib/source";

export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await getDashboardData();
  // Server component, one render per request: this is the clock the client hydrates against (components/RenderNow).
  // eslint-disable-next-line react-hooks/purity
  return <NewlyUp initial={initial} renderedAt={Date.now()} />;
}
