"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/lib/auth/client";
import type { WorkspaceSettings } from "@/lib/settings/workspace";
import { resolveBrandTheme, type BrandTheme } from "@/lib/settings/brand-theme";
import { BrandPreview, BrandThemeOptions } from "./brand-preview";

import { getLogoUrlWarning, isSupportedLogoFile, LOGO_BUCKET, uploadBrandingLogo } from "./branding-logo-upload";

type WorkspaceSettingsFormProps = {
  businessSlug: string;
  businessId: string;
  businessName: string;
  initialValues: WorkspaceSettings;
  canEdit: boolean;
};

type BrandingState = {
  brandName: string;
  logoUrl: string;
  theme: BrandTheme;
};

function toBrandingState(settings: WorkspaceSettings): BrandingState {
  return {
    brandName: settings.branding.brandName ?? "",
    logoUrl: settings.branding.logoUrl ?? "",
    theme: resolveBrandTheme(settings.branding.theme),
  };
}

export default function WorkspaceSettingsForm({ businessSlug, businessId, businessName, initialValues, canEdit }: WorkspaceSettingsFormProps) {
  const router = useRouter();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [branding, setBranding] = React.useState<BrandingState>(() => toBrandingState(initialValues));
  const [savingBranding, setSavingBranding] = React.useState(false);
  const [logoFile, setLogoFile] = React.useState<File | null>(null);
  const [draftLogoUrl, setDraftLogoUrl] = React.useState("");
  const [brandingStatus, setBrandingStatus] = React.useState<"idle" | "success" | "error">("idle");
  const [brandingError, setBrandingError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setBranding(toBrandingState(initialValues));
  }, [initialValues]);

  React.useEffect(() => {
    if (!logoFile) {
      setDraftLogoUrl("");
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setDraftLogoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  const brandingDisabled = savingBranding || !canEdit;

  const saveBranding = React.useCallback(async () => {
    setSavingBranding(true);
    setBrandingStatus("idle");
    setBrandingError(null);

    async function persistBranding(logoUrl: string) {
      const response = await fetch(`/company/${businessSlug}/settings/branding`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandName: branding.brandName,
          logoUrl,
          theme: branding.theme,
        }),
      });

      const body = (await response.json().catch(() => ({}))) as {
        branding?: WorkspaceSettings["branding"];
        error?: { message?: string };
      };

      if (!response.ok) {
        throw new Error(body.error?.message ?? "Unable to save branding.");
      }

      if (body.branding) {
        setBranding({
          brandName: body.branding.brandName ?? "",
          logoUrl: body.branding.logoUrl ?? "",
          theme: resolveBrandTheme(body.branding.theme),
        });
      }
    }

    try {
      if (logoFile) {
        await uploadBrandingLogo({
          storage: supabase.storage.from(LOGO_BUCKET),
          businessId,
          file: logoFile,
          persistLogoUrl: persistBranding,
        });
        setLogoFile(null);
      } else {
        await persistBranding(branding.logoUrl);
      }
      setBrandingStatus("success");
      router.refresh();
    } catch (error) {
      console.error(error);
      setBrandingStatus("error");
      setBrandingError(error instanceof Error ? error.message : "Unable to save branding.");
    } finally {
      setSavingBranding(false);
    }
  }, [branding, businessId, businessSlug, logoFile, router]);

  function onLogoFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const validation = isSupportedLogoFile(file);
    setBrandingStatus("idle");
    setBrandingError(validation.ok ? null : validation.error);
    if (validation.ok) setLogoFile(file);
  }

  const logoPreviewUrl = draftLogoUrl || branding.logoUrl.trim();
  const logoUrlWarning = getLogoUrlWarning(branding.logoUrl);

  return (
    <div className="space-y-6">
      {!canEdit && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          You can preview settings, but only workspace owners or admins can make changes.
        </div>
      )}

      <Card>
        <CardHeader className="space-y-1">
          <h2 id="branding" className="scroll-mt-20 text-lg font-semibold">Branding</h2>
          <p className="text-sm text-muted-foreground">Choose how this business looks across its branches.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {brandingError && (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
              {brandingError}
            </p>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="min-w-0 space-y-4">
              <div className="space-y-1">
                <label htmlFor="workspace-brand-name" className="text-sm font-medium text-foreground">Brand name</label>
                <Input
                  id="workspace-brand-name"
                  value={branding.brandName}
                  onChange={(event) => setBranding((prev) => ({ ...prev, brandName: event.target.value }))}
                  placeholder="If empty, uses workspace name"
                  disabled={brandingDisabled}
                />
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Logo (optional)</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={onLogoFileChange}
                  className="hidden"
                  disabled={brandingDisabled}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={brandingDisabled}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {logoPreviewUrl ? "Change logo" : "Choose logo"}
                </Button>
                <p className="text-xs text-muted-foreground">PNG or JPEG only, up to 2MB.</p>
                {logoPreviewUrl && <Button type="button" variant="ghost" disabled={brandingDisabled}
                  onClick={() => { setLogoFile(null); setBranding((previous) => ({ ...previous, logoUrl: "" })); setBrandingStatus("idle"); }}>
                  Remove logo
                </Button>}
              </div>
              <details className="space-y-1">
                <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">Use an image link</summary>
                <label htmlFor="workspace-logo-url" className="text-sm font-medium text-foreground">Logo URL</label>
                <Input
                  id="workspace-logo-url"
                  value={branding.logoUrl}
                  onChange={(event) => { setLogoFile(null); setBranding((prev) => ({ ...prev, logoUrl: event.target.value })); }}
                  placeholder="https://example.com/logo.png"
                  disabled={brandingDisabled}
                />
                <p className="text-xs text-muted-foreground">Any http(s) image URL is allowed.</p>
                {logoUrlWarning && <p className="text-xs text-amber-700">{logoUrlWarning}</p>}
              </details>
              <BrandThemeOptions value={branding.theme} disabled={brandingDisabled}
                onChange={(theme) => { setBranding((previous) => ({ ...previous, theme })); setBrandingStatus("idle"); }} />
            </div>
            <BrandPreview theme={branding.theme} businessName={branding.brandName.trim() || businessName} logoUrl={logoPreviewUrl} />
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
            <Button type="button" size="lg" disabled={brandingDisabled} onClick={saveBranding}>
              {savingBranding ? "Saving…" : "Save branding"}
            </Button>
            {brandingStatus === "success" && <span role="status" className="text-sm text-foreground">Branding saved.</span>}
            {brandingStatus === "error" && !brandingError && (
              <span className="text-sm text-destructive">Unable to save branding.</span>
            )}
          </div>
        </CardContent>
      </Card>

    </div>
  );
}
