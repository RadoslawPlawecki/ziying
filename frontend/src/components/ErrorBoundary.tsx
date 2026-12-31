/* A crash while drawing the interface shows the error page in its place instead of an empty window. Around the page
   (App.tsx: the sidebar stays, and another address clears it) and around the whole app (main.tsx). */
import { Component, type ReactNode } from 'react'
import { OfflineError } from '../api'
import ErrorPage from './ErrorPage'

/** A part of the app loaded on its own that did not come: the server is not there. */
const NOT_LOADED = /dynamically imported module|importing a module script/i

export default class ErrorBoundary extends Component<{ children: ReactNode; at?: string }, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('Unknown error') }
  }
  componentDidUpdate(before: { at?: string }) {
    // oxlint-disable-next-line react/no-did-update-set-state -- once, when the page changed
    if (this.state.error && before.at !== this.props.at) this.setState({ error: null })
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return <ErrorPage error={error instanceof Error && NOT_LOADED.test(error.message) ? new OfflineError() : error} />
  }
}
