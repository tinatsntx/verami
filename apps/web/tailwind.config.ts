import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef2ff",
          100: "#e0e7ff",
          200: "#c7d2fe",
          300: "#a5b4fc",
          400: "#818cf8",
          500: "#6366f1",
          600: "#4f46e5",
          700: "#4338ca",
          800: "#3730a3",
          900: "#312e81",
        },
        accent: {
          400: "#ff8572",
          500: "#ff6b57",
          600: "#e85d4b",
        },
        mint: {
          500: "#2ed7b5",
        },
        neutral: {
          50: "#f3f4f6",
          900: "#1f2937",
        },
      },
    },
  },
  plugins: [],
};

export default config;
