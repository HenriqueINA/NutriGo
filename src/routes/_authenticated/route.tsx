import { useEffect } from "react";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getProfile } from "@/lib/nutrition.functions";
import { AppShell } from "@/components/AppShell";
import { useTheme } from "@/lib/theme";

export const profileQueryOptions = queryOptions({
  queryKey: ["profile"],
  queryFn: () => getProfile(),
  staleTime: 60_000,
});

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      throw redirect({
        to: "/auth",
        search: { tab: "login", redirect: location.pathname },
      });
    }
    return { userEmail: data.user.email ?? "" };
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(profileQueryOptions),
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { data: profile } = useSuspenseQuery(profileQueryOptions);
  const { setTheme } = useTheme();

  useEffect(() => {
    setTheme(profile.theme);
  }, [profile.theme, setTheme]);

  return (
    <AppShell username={profile.username}>
      <Outlet />
    </AppShell>
  );
}