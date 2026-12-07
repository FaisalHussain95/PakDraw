import { Component } from 'react';

/**
 * Root error boundary (PD-020, owner decision (a)). On a render error it
 * renders nothing and calls `onFatal()`; AppRoot then remounts the app tree
 * under a new key (and a new boundary), which drops all in-progress state.
 *
 * The caught error is deliberately NOT stored or read here: logging happens
 * in the global handlers (field: RN$handleException, which React's
 * onCaughtError reaches through ReactFiberErrorDialog), as errorCode only.
 */
export default class FatalBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFatal();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
