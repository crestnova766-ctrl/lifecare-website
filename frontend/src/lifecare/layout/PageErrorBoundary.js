import React from "react";
import { Alert, AlertTitle, Button } from "@mui/material";

// Keeps the shell alive when one page crashes at runtime. Reset by changing `resetKey` (pathname).
export default class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error("LifeCare page crashed:", error, info && info.componentStack);
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => this.setState({ error: null })}>
              Try again
            </Button>
          }
        >
          <AlertTitle>This page could not be displayed</AlertTitle>
          {String((this.state.error && this.state.error.message) || this.state.error)}
        </Alert>
      );
    }
    return this.props.children;
  }
}
