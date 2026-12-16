import { AuthFrame } from "@/components/auth/AuthFrame";
import { LoginForm } from "@/components/auth/LoginForm";
import { WorkspaceSide } from "@/components/auth/Sides";

export const metadata = { title: "Sign in" };

export default function Login() {
  return (
    <AuthFrame side={<WorkspaceSide />}>
      <LoginForm heading="Welcome back" sub="Sign in to your SampBidX workspace." />
    </AuthFrame>
  );
}
