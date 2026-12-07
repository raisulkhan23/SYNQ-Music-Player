import { Email } from "@convex-dev/auth/providers/Email";
import axios from "axios";
import { RandomReader, generateRandomString } from "@oslojs/crypto/random";
import { buildSignInEmail } from "./signInEmail";

export const emailOtp = Email({
  id: "email-otp",
  maxAge: 60 * 15, // 15 minutes
  // This function can be asynchronous
  async generateVerificationToken() {
    const random: RandomReader = {
      read(bytes: Uint8Array) {
        crypto.getRandomValues(bytes);
      },
    };
    const alphabet = "0123456789";
    return generateRandomString(random, alphabet, 6);
  },
  async sendVerificationRequest({ identifier: email, token, expires }) {
    try {
      const message = buildSignInEmail({
        token,
        expires,
        recipient: email,
      });
      await axios.post(
        freebuffEmailSendUrl(),
        {
          to: [email],
          // The From value must be `Display Name <address>`. A bare name is
          // not an address, so the gateway discarded it and fell back to its
          // own project mailbox, which is why the inbox showed the generated
          // project slug ("famous-cloths-sip") instead of the product name.
          from: signInSender(),
          subject: message.subject,
          html: message.html,
          text: message.text,
        },
        { headers: freebuffEmailOtpHeaders() },
      );
    } catch (error) {
      throw freebuffEmailOtpError(error);
    }
  },
});

/**
 * The From header for sign-in codes.
 *
 * The display name comes from VLY_APP_NAME ("SynqMusic"), and the address is
 * the relay the gateway already delivers under. Both parts are required:
 * `Client <address>` is the only form that keeps the name, and the address has
 * to authenticate or receiving providers bin the message.
 */
export function signInSender(): string {
  const appName = process.env.VLY_APP_NAME?.trim() || "SynqMusic";
  const address =
    process.env.EMAIL_FROM_ADDRESS?.trim() || "no-reply@auth.freebuff.app";
  return `${appName} <${address}>`;
}

// Sign-in codes are sent by the Freebuff integrations gateway, which knows
// this project by its own key: VLY_INTEGRATION_KEY, a Convex environment
// variable set when the project was created. `/v1/email/send` accepts the
// branded HTML and text template; the OTP itself is still generated and
// verified by Convex Auth, never by the gateway.
function freebuffEmailSendUrl(): string {
  const base =
    process.env.VLY_INTEGRATION_BASE_URL || "https://integrations.vly.ai";
  return `${base.replace(/\/+$/, "")}/v1/email/send`;
}

function freebuffEmailOtpHeaders(): Record<string, string> {
  const key = process.env.VLY_INTEGRATION_KEY;
  if (!key) {
    throw new Error(
      "VLY_INTEGRATION_KEY is not set on this Convex deployment, so email sign-in cannot send codes.",
    );
  }
  return { Authorization: `Bearer ${key}` };
}

// Never stringify the whole request error: it carries the request headers.
function freebuffEmailOtpError(error: unknown): Error {
  const response = (
    error as { response?: { status?: number; data?: { error?: unknown } } }
  )?.response;
  if (response) {
    const detail =
      typeof response.data?.error === "string" ? `: ${response.data.error}` : "";
    return new Error(
      `Could not send the sign-in code (HTTP ${response.status})${detail}`,
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`Could not send the sign-in code: ${message}`);
}
