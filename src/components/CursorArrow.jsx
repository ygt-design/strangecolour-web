import styled from "styled-components";
import scarrowUrl from "../assets/SCARROW.svg";

const TRANSFORMS = {
  up: "rotate(-90deg)",
  down: "rotate(90deg)",
  left: "scaleX(-1)",
  right: "",
};

const Cursor = styled.div`
  position: fixed;
  top: 0;
  left: 0;
  z-index: 20;
  pointer-events: none;
  user-select: none;
  visibility: ${(p) => (p.$direction ? "visible" : "hidden")};
  /* Dark on light and light on dark, whatever is behind it. */
  mix-blend-mode: difference;

  img {
    display: block;
    height: clamp(1.5rem, 6vw, 3.5rem);
    width: auto;
    filter: invert(1);
    transform: translate(-50%, -50%) ${(p) => TRANSFORMS[p.$direction] ?? ""};
  }

  @media (hover: none) { display: none; }
`;

/**
 * The arrow that stands in for the mouse pointer. Place it by setting the ref's
 * `transform`, so moving the mouse doesn't re-render; hidden without a direction.
 */
function CursorArrow({ ref, direction }) {
  return (
    <Cursor ref={ref} $direction={direction} aria-hidden>
      <img src={scarrowUrl} alt="" />
    </Cursor>
  );
}

export default CursorArrow;
