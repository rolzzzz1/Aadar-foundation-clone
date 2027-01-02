/** Shared heading font used across the site. */
export const TITLE_FONT_FAMILY =
  '"Nunito", "Nunito-fallback", "Lato", "Lato-fallback", "Helvetica", "Arial", sans-serif';

/** Slightly lighter Nunito for subheadings and labels. */
export const SUBTITLE_FONT_FAMILY =
  '"Nunito Subtitle", "Nunito", "Nunito-fallback", "Lato", "Lato-fallback", "Helvetica", "Arial", sans-serif';

export const BODY_FONT_FAMILY = '"Lato", "Lato-fallback", "Helvetica", "Arial", sans-serif';

/** Main section heading with a short orange accent line underneath. */
export const sectionHeadingSx = (align = "center") => ({
  fontFamily: TITLE_FONT_FAMILY,
  fontWeight: 800,
  fontSize: { xs: "1.5rem", sm: "1.625rem", md: "2rem", lg: "2.125rem", xl: "2.25rem" },
  letterSpacing: "-0.01em",
  'html[lang="hi"] &': { letterSpacing: "normal" },
  lineHeight: 1.2,
  position: "relative",
  pb: "12px",
  "&::after": {
    content: '""',
    position: "absolute",
    bottom: 0,
    left: align === "center" ? "50%" : 0,
    transform: align === "center" ? "translateX(-50%)" : "none",
    width: { xs: "40px", md: "48px" },
    height: "3px",
    borderRadius: "2px",
    backgroundColor: "#ECA533",
    pointerEvents: "none",
  },
});

export const subtitleSx = {
  fontFamily: SUBTITLE_FONT_FAMILY,
  fontWeight: 700,
  letterSpacing: "normal",
};
