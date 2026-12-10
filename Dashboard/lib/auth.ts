import { headers } from "next/headers";

export type AuthUser = {
  id: number;
  email: string;
  full_name: string;
  role: "student" | "instructor" | "super_admin";
};

const apiBase =
  process.env.DJANGO_API_INTERNAL_URL || "http://127.0.0.1:8001/api";
const publicOrigin =
  process.env.PUBLIC_SITE_ORIGIN ||
  (process.env.NODE_ENV === "development"
    ? "http://localhost:8443"
    : "https://www.learnisphere.com");

export async function getCurrentUser(): Promise<AuthUser | null> {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie");
  if (!cookie) return null;

  const response = await fetch(`${apiBase}/auth/me/`, {
    headers: { cookie },
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) {
    throw new Error(`Session validation failed with status ${response.status}`);
  }
  const body = (await response.json()) as { user?: AuthUser };
  return body.user ?? null;
}

export async function getPublicOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const forwardedHost = requestHeaders.get("x-forwarded-host");
  const host =
    forwardedHost && forwardedHost !== "127.0.0.1:3000" && forwardedHost !== "localhost:3000"
      ? forwardedHost
      : process.env.PUBLIC_SITE_ORIGIN || "http://localhost:8443";
  if (host.startsWith("http://") || host.startsWith("https://")) {
    return host.replace(/\/+$/, "");
  }
  const proto =
    requestHeaders.get("x-forwarded-proto") ||
    (host.includes("localhost") || host.includes("127.0.0.1") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function loginLocation(returnTo: string): Promise<string> {
  const origin = await getPublicOrigin();
  const params = new URLSearchParams({ next: returnTo });
  return `${origin}/login?${params.toString()}`;
}

export function dashboardLocation(role: "student" | "instructor" | "admin"): string {
  return `/${role}`;
}

export function roleDashboardTarget(role: AuthUser["role"]): "student" | "instructor" | "admin" {
  if (role === "super_admin") return "admin";
  if (role === "instructor") return "instructor";
  return "student";
}
