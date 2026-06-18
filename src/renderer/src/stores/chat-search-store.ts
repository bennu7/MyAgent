import { create } from 'zustand'
import type { Message } from '../types/chat'

export interface ChatSearchState {
  isSearchActive: boolean
  searchKeyword: string
  searchMatches: Message[]
  isSearching: boolean
  currentMatchIndex: number

  setIsSearchActive: (val: boolean) => void
  setSearchKeyword: (kw: string) => void
  setSearchMatches: (matches: Message[]) => void
  setIsSearching: (isSearching: boolean) => void
  setCurrentMatchIndex: (idx: number) => void
  closeSearch: () => void
}

export const useChatSearchStore = create<ChatSearchState>((set) => ({
  isSearchActive: false,
  searchKeyword: '',
  searchMatches: [],
  isSearching: false,
  currentMatchIndex: 0,

  setIsSearchActive: (val) => set({ isSearchActive: val }),
  setSearchKeyword: (kw) => set({ searchKeyword: kw }),
  setSearchMatches: (matches) => set({ searchMatches: matches }),
  setIsSearching: (isSearching) => set({ isSearching }),
  setCurrentMatchIndex: (idx) => set({ currentMatchIndex: idx }),
  closeSearch: () =>
    set({
      isSearchActive: false,
      searchKeyword: '',
      searchMatches: [],
      isSearching: false,
      currentMatchIndex: 0
    })
}))
