import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";

// Short-lived signed links for files in the private captures bucket, created
// in the browser. The storage policies decide who may sign what: a file
// follows the same rule as its capture row.

const URL_TTL_SECONDS = 3600;

async function createSignedUrls(
  paths: string[],
): Promise<Map<string, string>> {
  const { data, error } = await supabase.storage
    .from("captures")
    .createSignedUrls(paths, URL_TTL_SECONDS);
  if (error) throw error;
  const byPath = new Map<string, string>();
  for (const item of data) {
    const { path, signedUrl } = item;
    if (typeof path === "string" && typeof signedUrl === "string" && signedUrl !== "") {
      byPath.set(path, signedUrl);
    }
  }
  return byPath;
}

export function useSignedUrls(paths: string[]) {
  const sorted = [...paths].sort();
  return useQuery({
    queryKey: ["storage", "signed-urls", ...sorted] as const,
    enabled: sorted.length > 0,
    queryFn: () => createSignedUrls(sorted),
    // Refresh well before the hour-long links expire.
    staleTime: 45 * 60 * 1000,
  });
}
