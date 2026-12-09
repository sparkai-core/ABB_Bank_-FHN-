from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth import User, get_current_user
from app.matching import list_norms

router = APIRouter(tags=["norms"])


@router.get("/api/norms")
def norms(_: Annotated[User, Depends(get_current_user)]):
    return {"norms": list_norms()}


@router.get("/api/norms/search")
def search(q: str = "", limit: int = 8, _: User = Depends(get_current_user)):
    query = (q or "").strip().lower()
    all_norms = list_norms()
    if not query:
        return {"norms": all_norms[:limit]}
    words = query.split()
    ranked = []
    for norm in all_norms:
        hay = f"{norm['code']} {norm.get('name_en','')} {norm.get('name_az','')} {norm.get('section_en','')}".lower()
        score = (10 if norm["code"].startswith(query) else 0) + sum(1 for word in words if word in hay)
        if score:
            ranked.append((score, norm))
    ranked.sort(key=lambda item: item[0], reverse=True)
    return {"norms": [item[1] for item in ranked[:limit]]}
