import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Tailwind shadcn tokens kept for compatibility
        border: "var(--wz-border)",
        input: "var(--wz-surface-2)",
        ring: "var(--wz-accent)",
        background: "var(--wz-bg)",
        foreground: "var(--wz-fg)",

        // WebZen brand tokens
        wz: {
          bg:          "var(--wz-bg)",
          surface:     "var(--wz-surface)",
          surface2:    "var(--wz-surface-2)",
          surface3:    "var(--wz-surface-3)",
          border:      "var(--wz-border)",
          borderHover: "var(--wz-border-hover)",
          fg:          "var(--wz-fg)",
          muted:       "var(--wz-fg-muted)",
          dim:         "var(--wz-fg-dim)",
          faint:       "var(--wz-fg-faint)",
          accent:      "var(--wz-accent)",
          accentHover: "var(--wz-accent-hover)",
          warn:        "var(--wz-warn)",
          error:       "var(--wz-error)",
          info:        "var(--wz-info)",
        },
      },
      borderRadius: {
        lg: "12px",
        md: "10px",
        sm: "6px",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SF Mono", "JetBrains Mono", "monospace"],
      },
      letterSpacing: {
        tightest: "-0.04em",
      },
      keyframes: {
        "fade-up": {
          "0%":   { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "shimmer": {
          "0%":   { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "fade-up": "fade-up 600ms cubic-bezier(0.16, 1, 0.3, 1) forwards",
        "shimmer": "shimmer 2s linear infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
