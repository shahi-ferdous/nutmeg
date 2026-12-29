import { redirect } from "next/navigation";

/** The page was renamed from "Quick capture" to "Express entry". */
export default async function Page(props: PageProps<"/w/[slug]/capture">) {
  const { slug } = await props.params;
  redirect(`/w/${slug}/express`);
}
