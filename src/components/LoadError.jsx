import styled from "styled-components";
import { Grid, GridCell } from "../grid";
import { typeBody } from "../styles";

const Message = styled.div`
  ${typeBody}

  button {
    margin-top: 0.75em;
    border: none;
    background: none;
    padding: 0;
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
    cursor: pointer;

    &:hover,
    &:focus-visible { color: var(--color-accent-green); }
  }
`;

/** Shown in place of a page whose content couldn't be loaded. */
function LoadError({ onRetry }) {
  return (
    <main>
      <Grid as="div">
        <GridCell $span={12} $spanMobile={4}>
          <Message role="alert">
            <p>This page didn’t load.</p>
            <button type="button" onClick={onRetry}>Try again</button>
          </Message>
        </GridCell>
      </Grid>
    </main>
  );
}

export default LoadError;
