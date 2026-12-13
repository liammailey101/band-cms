import { socialFeedImageResponse } from "@/sites/social-feed-route";

type Context = { params: Promise<{ post: string }> };

/** A copied Instagram post's image, for the Social feed Component, at `/_social-feed/<post id>`. */
export async function GET(request: Request, { params }: Context) {
  const { post } = await params;
  return socialFeedImageResponse(request, post);
}
