export async function requestEmailVerification(email: string) {
  const response = await fetch("/api/auth/request-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

  if (!response.ok) {
    throw new Error("Failed to send verification email");
  }

  return response.json();
}
