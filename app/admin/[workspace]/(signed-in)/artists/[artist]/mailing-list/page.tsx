import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { mailingListForStaff } from "@/mailing/mailing-lists";
import { PROVIDERS } from "@/mailing/providers";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; connected?: string; saved?: string; disconnected?: string }>;
};

export const metadata: Metadata = { title: "Mailing list" };

/**
 * The Artist's mailing list: connect its Mailchimp or Kit account with an
 * API key, then pick the list that Mailing list sign-up Components send
 * visitors to. For owners and Editors of the Artist.
 */
export default async function MailingListScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const error = workspaceErrorMessage(query.error);
  const errorOn = (name: string) => (error && query.field === name ? error : null);
  const { staff } = await requireStaff(slug);
  const { artist, connection, lists, listsError } = await mailingListForStaff(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const base = adminPath(slug, `/artists/${artist.id}/mailing-list`);
  const listsProblem = workspaceErrorMessage(listsError ?? undefined);

  return (
    <>
      <PageHeader title={`${artist.name}: Mailing list`} back={{ href: adminPath(slug), label: "Artists" }}>
        Sign-ups from the Mailing list sign-up Component, on any of {artist.name}&apos;s Sites, go to the list you pick here.
      </PageHeader>
      {query.connected ? <Notice className="mb-6">Connected. Now pick the list sign-ups go to.</Notice> : null}
      {query.saved ? <Notice className="mb-6">Saved. Sign-ups now go to {connection?.listName}.</Notice> : null}
      {query.disconnected ? <Notice className="mb-6">Disconnected. Sign-up forms are hidden until you connect a list again.</Notice> : null}
      <FormError message={error && !query.field ? error : null} className="mb-6" />

      <div className="grid gap-6">
        {connection ? (
          <SectionCard title={`Connected to ${PROVIDERS[connection.provider].name}`}>
            <p className="text-sm text-muted-foreground">
              {connection.listName ? `Sign-ups go to ${connection.listName}.` : "No list picked yet, so sign-up forms are hidden on the Sites."}
            </p>
            {listsProblem ? (
              <p className="text-sm font-medium text-destructive" role="status">
                {`Couldn't load the lists: ${listsProblem}`}
              </p>
            ) : null}
            {lists && lists.length > 0 ? (
              <form method="post" action={`${base}/list`} className="grid max-w-md gap-4">
                <SelectField
                  id="mailing-listId"
                  name="listId"
                  label={connection.provider === "mailchimp" ? "Audience" : "Form"}
                  options={lists.map((list) => ({ value: list.id, label: list.name }))}
                  defaultValue={connection.listId ?? undefined}
                  hint={connection.provider === "kit" ? "Kit adds sign-ups to this form, and its own settings decide whether they confirm by email." : "New sign-ups get an email from Mailchimp asking them to confirm."}
                  error={errorOn("listId")}
                />
                <Button type="submit" className="justify-self-start">
                  Save list
                </Button>
              </form>
            ) : !listsProblem ? (
              <p className="text-sm">{`This ${PROVIDERS[connection.provider].name} account has no ${connection.provider === "mailchimp" ? "audiences" : "forms"} yet. Make one there, then reload this page.`}</p>
            ) : null}
            <form method="post" action={`${base}/disconnect`}>
              <Button type="submit" variant="destructive-outline">
                Disconnect
              </Button>
            </form>
          </SectionCard>
        ) : null}

        <SectionCard title={connection ? "Connect a different account" : "Connect an account"}>
          <form method="post" action={`${base}/connect`} className="grid max-w-md gap-4">
            <SelectField
              id="mailing-provider"
              name="provider"
              label="Service"
              options={[
                { value: "mailchimp", label: "Mailchimp" },
                { value: "kit", label: "Kit (ConvertKit)" },
              ]}
              defaultValue={connection?.provider}
              error={errorOn("provider")}
            />
            <Field
              id="mailing-apiKey"
              name="apiKey"
              type="password"
              autoComplete="off"
              label="API key"
              required
              maxLength={200}
              hint="Mailchimp: Profile → Extras → API keys. Kit: Settings → Developer → API keys (a v4 key). It is stored encrypted."
              error={errorOn("apiKey")}
            />
            <Button type="submit" className="justify-self-start">
              Connect
            </Button>
          </form>
        </SectionCard>
      </div>
    </>
  );
}
