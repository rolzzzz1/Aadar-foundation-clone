const publicAsset = (path) => `${process.env.PUBLIC_URL || ""}${path}`;

/** Public URLs match the homepage preloads, so the logo is downloaded once. */
export const BRAND_LOGOS = {
  hindiWhite: {
    primary: publicAsset("/assets/images/aadarHindiWhite.webp"),
    fallback: publicAsset("/assets/images/aadarHindiWhite.png"),
  },
  hindiYellow: {
    primary: publicAsset("/assets/images/aadarHindiYellow.webp"),
    fallback: publicAsset("/assets/images/aadarHindiYellow.png"),
  },
  navbar: {
    primary: publicAsset("/assets/images/logos/logo-aadar-nav.webp"),
    fallback: publicAsset("/assets/images/logos/logo-aadar-nav.jpg"),
  },
};

export { publicAsset };
