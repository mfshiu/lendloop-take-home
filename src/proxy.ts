import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Sends signed-out visitors of the board to sign in. This is a convenience
// only; every Convex function checks the caller again.
const isBoard = createRouteMatcher(["/board(.*)"]);

export default clerkMiddleware(async (auth, request) => {
  if (isBoard(request)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
