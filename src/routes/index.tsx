import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Globe, Instagram } from "lucide-react";
import { LoadingScreen } from "@/components/loading-screen";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { useAppAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Mi Turno Ya Reservado" },
      {
        name: "description",
        content:
          "Encontrá sucursales, equipos, servicios y ubicaciones, y reservá turnos online fácilmente. Si desea realizar alguna página web, seguinos en Instagram y conocé LRG Web Developer.",
      },
      { name: "robots", content: "index, follow" },
      {
        property: "og:title",
        content: "Mi Turno Ya Reservado",
      },
      {
        property: "og:description",
        content:
          "Encontrá sucursales, equipos, servicios y ubicaciones, y reservá turnos online fácilmente. Si desea realizar alguna página web, seguinos en Instagram y conocé LRG Web Developer.",
      },
      { name: "twitter:title", content: "Mi Turno Ya Reservado" },
      {
        name: "twitter:description",
        content:
          "Encontrá sucursales, equipos, servicios y ubicaciones, y reservá turnos online fácilmente.",
      },
    ],
    links: [
      {
        rel: "canonical",
        href: "https://mi-turno-ya-reservado.vercel.app/",
      },
    ],
  }),
  component: RootRedirect,
});

function RootRedirect() {
  const { isAuthenticated, isLoading, role } = useAppAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isLoading || !isAuthenticated || !role) return;

    const returnPath = window.sessionStorage.getItem("kinde-auth-return-path");
    window.sessionStorage.removeItem("kinde-auth-return-path");

    if (role === "admin" && returnPath === "/agenda")
      void navigate({ to: "/agenda", replace: true });
    else if (role === "admin" && (returnPath === "/admin" || returnPath === "/estadisticas"))
      void navigate({ to: "/estadisticas", replace: true });
    else if (role === "admin") void navigate({ to: "/configuracion", replace: true });
    else if (role === "client" && returnPath?.startsWith("/reserva/"))
      void navigate({ to: returnPath as never, replace: true });
    else if (role === "client" && returnPath === "/mis-datos")
      void navigate({ to: "/mis-datos", replace: true });
    else if (role === "client") void navigate({ to: "/mis-turnos", replace: true });
  }, [isAuthenticated, isLoading, navigate, role]);

  if (isLoading || isAuthenticated) {
    return (
      <LoadingScreen
        message={isLoading ? "Verificando tu sesión…" : "Finalizando el inicio de sesión…"}
      />
    );
  }

  return (
    <div className="min-h-screen bg-gradient-dark">
      <SiteHeader />
      <main className="mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-5xl items-center justify-center px-4 py-12">
        <section className="w-full max-w-2xl rounded-3xl border border-gold/30 bg-card p-8 text-center shadow-2xl sm:p-12">
          <p className="text-xs uppercase tracking-[0.3em] text-gold">Mi Turno Ya Reservado</p>
          <h1 className="mt-3 font-display text-3xl font-semibold sm:text-4xl">
            Gestioná o consultá tus turnos
          </h1>
          <p className="mx-auto mt-4 max-w-lg text-muted-foreground">
            Ingresá o creá una cuenta. Para reservar, abrí el enlace de la sucursal que querés
            visitar.
          </p>
          <Button
            type="button"
            className="mt-7 bg-gold text-primary-foreground hover:bg-gold-soft"
            onClick={() => window.dispatchEvent(new Event("mi-turno-ya:open-auth-dialog"))}
          >
            Ingresar o crear cuenta
          </Button>
          <p className="mt-5 text-sm text-muted-foreground">
            Si desea realizar alguna página web, seguinos en Instagram y conocé LRG Web Developer:
          </p>
          <nav aria-label="Más información" className="mt-3 flex justify-center gap-5">
            <a
              href="https://www.instagram.com/lrg.web.developer"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram de LRG Web Developer"
              title="Instagram de LRG Web Developer"
              className="text-gold transition-colors hover:text-gold-soft"
            >
              <Instagram aria-hidden="true" className="h-5 w-5" />
            </a>
            <a
              href="https://lrg-web-developer.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Proyectos de LRG Web Developer"
              title="Proyectos de LRG Web Developer"
              className="text-gold transition-colors hover:text-gold-soft"
            >
              <Globe aria-hidden="true" className="h-5 w-5" />
            </a>
          </nav>
        </section>
      </main>
    </div>
  );
}
