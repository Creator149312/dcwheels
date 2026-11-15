"use client";

import Image from "next/image";
import { signIn } from "next-auth/react";
import { Button } from "./ui/button";
import toast from "react-hot-toast";

export default function SignInBtn({ callbackUrl = "/u/me", fullWidth = false }) {
  const handleGoogleSignIn = async () => {
    try {
      const completionUrl = `/auth/complete?returnTo=${encodeURIComponent(callbackUrl)}`;
      await signIn("google", { callbackUrl: completionUrl });
    } catch (error) {
      toast.error("Google Sign-in failed");
    }
  };

  return (
    <Button
      onClick={handleGoogleSignIn}
      type="button"
      variant="outline"
      size="lg"
      className={`${
        fullWidth ? "w-full" : "m-2"
      } h-11 gap-2 font-medium border-border hover:bg-muted`}
    >
      <Image
        src="/google-logo.png"
        alt=""
        height={20}
        width={20}
        aria-hidden="true"
      />
      <span>Continue with Google</span>
    </Button>
  );
}