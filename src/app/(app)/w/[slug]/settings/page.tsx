import { redirect } from "next/navigation";

export default async function SettingsIndexPage(
  props: PageProps<"/w/[slug]/settings">,
) {
  const { slug } = await props.params;
  redirect(`/w/${slug}/settings/members`);
}
