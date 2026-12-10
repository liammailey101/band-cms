import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { deleteEnquiry } from "@/forms/enquiries";

type Context = { params: Promise<{ workspace: string; artist: string; enquiry: string }> };

/** Delete an enquiry, once the delete screen has confirmed it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, enquiry } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/enquiries`;
  return handleStaffForm(request, workspace, `${list}/${encodeURIComponent(enquiry)}`, async (signedIn) => {
    await deleteEnquiry(getDb(), signedIn.staff, artist, enquiry);
    return `${list}?deleted=1`;
  });
}
