# Band CMS

A hosted platform where management companies build and run the websites of every artist they manage, from one place.

## Language

### Accounts

**Workspace**:
One management company's account, holding every Artist it manages and everything belonging to them.
_Avoid_: Account, organisation, agency, tenant

**Artist**:
A solo act or a band managed within a Workspace.
_Avoid_: Band, act, client

### Sites

**Site**:
One website with its own address, belonging to an Artist. An Artist can have several, such as a main site and a tour microsite.
_Avoid_: Website, microsite (as a separate concept), project

**Page**:
A single addressable page of a Site, made of an ordered stack of components.

**Theme**:
The look of one Site: its design tokens and custom CSS.
_Avoid_: Skin, style, template

### Content

**Content**:
The material an Artist publishes (gigs, releases, news, galleries and the like). It belongs to the Artist, so every one of that Artist's Sites can show it.
_Avoid_: Site content, posts (as a catch-all)
