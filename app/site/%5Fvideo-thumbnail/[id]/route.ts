import { videoThumbnailResponse } from "@/sites/video-thumbnail-route";

type Context = { params: Promise<{ id: string }> };

/** The poster image of a YouTube video in one of the Site's Artist's published Video galleries, at `/_video-thumbnail/<id>`. */
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return videoThumbnailResponse(request, id);
}
