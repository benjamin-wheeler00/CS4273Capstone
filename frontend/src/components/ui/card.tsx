/* frontend/src/components/ui/card.tsx -------------------------------------------------------------------------------------------------------------------------------------------------------

  This file contains the Card component and its subcomponents for the application.
  It defines a customizable card layout with header, title, description, action, content, and footer sections.

-------------------------------------------------------------------------------------------------------------------------------------------------------*/

import * as React from "react"

import { cn } from "@/lib/utils"

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Card function that renders a customizable card layout with various sections.
  It supports additional props and class names for styling.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "bg-card text-card-foreground flex flex-col gap-6 rounded-xl border py-6 shadow-sm",
        className
      )}
      {...props}
    />
  )
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  CardHeader function that renders the header section of the card.
  It supports additional props and class names for styling.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6",
        className
      )}
      {...props}
    />
  )
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  CardTitle function that renders the title section of the card.
  It supports additional props and class names for styling.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("leading-none font-semibold", className)}
      {...props}
    />
  )
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  CardDescription function that renders the description section of the card.
  It supports additional props and class names for styling.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  CardAction function that renders the action section of the card.
  It supports additional props and class names for styling.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className
      )}
      {...props}
    />
  )
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  CardContent function that renders the content section of the card.
  It supports additional props and class names for styling.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-6", className)}
      {...props}
    />
  )
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  CardFooter function that renders the footer section of the card.
  It supports additional props and class names for styling.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center px-6 [.border-t]:pt-6", className)}
      {...props}
    />
  )
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Export the Card component and its subcomponents for use in other parts of the application.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
