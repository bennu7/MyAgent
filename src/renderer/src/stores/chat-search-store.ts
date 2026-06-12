import { create } from 'zustand'

export interface ChatSearchState {
  isSearchActive: boolean
  searchKeyword: string
  searchMatches: any[]
  currentMatchIndex: number

  setIsSearchActive: (val: boolean) => void
  setSearchKeyword: (kw: string) => void
  setSearchMatches: (matches: any[]) => void
  setCurrentMatchIndex: (idx: number) => void
  closeSearch: () => void
}

export const useChatSearchStore = create<ChatSearchState>((set) => ({
  isSearchActive: false,
  searchKeyword: '',
  searchMatches: [],
  currentMatchIndex: 0,

  setIsSearchActive: (val) => set({ isSearchActive: val }),
  setSearchKeyword: (kw) => set({ searchKeyword: kw }),
  setSearchMatches: (matches) => set({ searchMatches: matches }),
  setCurrentMatchIndex: (idx) => set({ currentMatchIndex: idx }),
  closeSearch: () =>
    set({
      isSearchActive: false,
      searchKeyword: '',
      searchMatches: [],
      currentMatchIndex: 0
    })
}))
