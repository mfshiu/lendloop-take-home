// Convex accepts Clerk session tokens issued for the "convex" audience.
// CLERK_JWT_ISSUER_DOMAIN is set on the deployment: npx convex env set ...
const authConfig = {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};

export default authConfig;
