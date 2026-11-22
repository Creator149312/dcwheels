import React from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import { Tailwind } from "@react-email/tailwind";
import apiConfig from "@utils/ApiUrlConfig";

// const baseUrl = process.env.VERCEL_URL
//   ? `https://${process.env.VERCEL_URL}`
//   : "";

const PasswordResetEmail = ({ email, token }) => {
  const resetUrl = `${apiConfig.baseUrl}/reset-password?token=${encodeURIComponent(token || "")}`;

  return (
    <Html>
      <Head />
      <Preview>Reset your Spinpapa password (link valid for 1 hour).</Preview>
      <Tailwind>
        <Body className="bg-[#f8fafc] font-sans text-slate-800">
          <Container className="mx-auto my-8 max-w-[520px] rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <Section className="mb-6">
              <Text className="text-xl font-black tracking-tight text-slate-900 m-0">
                Spinpapa
              </Text>
            </Section>

            <Section className="mb-4">
              <Text className="text-2xl font-bold tracking-tight text-slate-900 leading-snug m-0 mb-2">
                Reset your password
              </Text>
              <Text className="text-sm text-slate-600 m-0 leading-relaxed">
                We received a request to reset the password for your Spinpapa
                account associated with{" "}
                <strong className="text-slate-900">{email}</strong>.
              </Text>
            </Section>

            <Section className="my-6 text-center">
              <Button
                className="inline-block rounded-xl bg-slate-900 px-6 py-3.5 text-center text-sm font-bold text-white no-underline shadow-sm"
                href={resetUrl}
              >
                Reset Password &rarr;
              </Button>
            </Section>

            <Hr className="border-t border-slate-200 my-6" />

            <Section>
              <Text className="text-xs text-slate-500 m-0 leading-5">
                This link expires in 1 hour. If you didn&apos;t request a
                password reset, you can safely ignore this email &mdash; your
                password will stay unchanged.
              </Text>
              <Text className="text-xs text-slate-400 m-0 mt-2">
                &mdash; The Spinpapa Team
              </Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
};

export default PasswordResetEmail;
