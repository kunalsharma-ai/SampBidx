import { AuthFrame } from "@/components/auth/AuthFrame";
import { LoginForm } from "@/components/auth/LoginForm";
import { ConsoleSide } from "@/components/auth/Sides";

export const metadata = { title: "Console Admin sign in" };

export default function ConsoleLogin() {
  return (
    <AuthFrame variant="console" side={<ConsoleSide />}>
      <LoginForm console fixedEmail="bids@frequentresearch.com" heading="Console Admin" sub="Platform control for Frequent Research. Only the authorised console account can sign in here." />
    </AuthFrame>
  );
}
