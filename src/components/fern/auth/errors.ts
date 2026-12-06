export function googleSignInErrorMessage(error: { code?: string; status?: number }): string {
  // Better Auth returns 404/PROVIDER_NOT_FOUND when Google is not configured.
  // Other 404s (for example ID_TOKEN_NOT_SUPPORTED) do not imply missing setup.
  if (error.code === "PROVIDER_NOT_FOUND") {
    return "Google sign-in isn't set up yet. Use your email and password instead.";
  }
  return "Google sign-in didn't work. Try again, or use your email and password.";
}
