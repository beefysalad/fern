import { describe, expect, it } from "vitest";
import { getTurnstilePlugins } from "./turnstile";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;

describe("getTurnstilePlugins", () => {
  it("is off when no secret key is set", () => {
    expect(getTurnstilePlugins(env({}))).toEqual([]);
    expect(getTurnstilePlugins(env({ TURNSTILE_SECRET_KEY: "   " }))).toEqual([]);
  });

  it("adds the captcha plugin when a secret key is set", () => {
    const plugins = getTurnstilePlugins(env({ TURNSTILE_SECRET_KEY: "secret" }));
    expect(plugins).toHaveLength(1);
    expect(plugins[0].id).toBe("captcha");
  });
});
