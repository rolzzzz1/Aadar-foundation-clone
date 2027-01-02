/**
=========================================================
* Material Kit 2 React - v2.1.0
=========================================================

* Product Page: https://www.creative-tim.com/product/material-kit-react
* Copyright 2023 Creative Tim (https://www.creative-tim.com)

Coded by www.creative-tim.com

 =========================================================

* The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
*/

// prop-types is a library for typechecking of props
import PropTypes from "prop-types";

// @mui material components
import Card from "@mui/material/Card";
import Grid from "@mui/material/Grid";

// Material Kit 2 React components
import MKBox from "components/MKBox";
import MKTypography from "components/MKTypography";
import { subtitleSx } from "utils/fonts";

function HorizontalTeamCard({
  image,
  name,
  position,
  // description
}) {
  const [firstName, lastName = ""] = String(name || "").split(" ");
  const isLongLastName = lastName.length >= 11 || lastName === "सूर्यवंशी";

  return (
    <Card
      sx={{
        mt: 3,
        padding: "10px",
        // minHeight: "200px"
        backgroundColor: "#f0f2f5",
      }}
    >
      <Grid container>
        <Grid
          item
          xs={2}
          sm={4}
          md={4}
          lg={4}
          // sx={{ mt: -6 }}
        >
          <MKBox width="100%" pt={2} pb={1} px={{ xs: 0.5, sm: 2 }}>
            <MKBox
              component="img"
              src={image}
              alt={name}
              // width="100%"
              borderRadius="md"
              shadow="lg"
              width={{ xs: "80px", sm: "150px", md: "150px", lg: "150px" }}
              height={{ xs: "80px", sm: "150px", md: "150px", lg: "150px" }}
              loading="lazy"
              decoding="async"
              // width="150px"
              // height="150px"
              // border="solid 1px #777"
            />
          </MKBox>
        </Grid>
        <Grid
          item
          xs={10}
          sm={8}
          md={8}
          lg={8}
          sx={{
            my: "auto",
            // paddingLeft: "40px",
          }}
          pl={{ xs: 6, sm: 9 }}
        >
          <MKBox
            pt={{ xs: 1, lg: 1.5 }}
            pb={2.5}
            pr={{ xs: 0, sm: 3 }}
            pl={{ xs: 3, lg: 1 }}
            lineHeight={1}
          >
            <MKTypography
              variant="h6"
              fontSize={{ xs: "0.8rem", sm: "1.1rem" }}
              sx={{ ...subtitleSx, color: "#1f2a44", letterSpacing: "0.05rem" }}
            >
              {firstName}
            </MKTypography>
            <MKTypography
              variant="h6"
              className={isLongLastName ? "team-last-name-long" : undefined}
              fontSize={{ xs: "0.7rem", sm: "0.95rem" }}
              sx={{
                ...subtitleSx,
                color: "#1f2a44",
                letterSpacing: "0.05rem",
                whiteSpace: isLongLastName ? "nowrap" : "normal",
              }}
            >
              {lastName}
            </MKTypography>
            <MKTypography
              variant="h6"
              // fontSize="0.8rem"
              fontSize={{ xs: "0.65rem", sm: "0.8rem" }}
              sx={{ fontWeight: "500" }}
              color={position.color}
              mb={1}
              pt={1}
            >
              {position.label}
            </MKTypography>
            {/* <MKTypography variant="body" fontSize="0.75rem" mb={1}>
              Some text description Some text description
            </MKTypography> */}
          </MKBox>
        </Grid>
      </Grid>
    </Card>
  );
}

// Typechecking props for the HorizontalTeamCard
HorizontalTeamCard.propTypes = {
  image: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
  position: PropTypes.shape({
    color: PropTypes.oneOf([
      "primary",
      "secondary",
      "info",
      "success",
      "warning",
      "error",
      "dark",
      "light",
    ]),
    label: PropTypes.string.isRequired,
  }).isRequired,
  description: PropTypes.string.isRequired,
};

export default HorizontalTeamCard;
