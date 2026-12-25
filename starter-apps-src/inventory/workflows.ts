import { workflow } from "@silvermoon/sdk";

export const workflows = [
  workflow({
    modelApiName: "stock_move",
    fieldApiName: "status",
    initialState: "draft",
    lockedStates: ["done", "cancelled"],
    transitions: [
      {
        name: "complete_move",
        label: "Complete Move",
        fromStates: ["draft"],
        toState: "done",
        variant: "default",
        allowedRoles: [],
        guardExpr: null,
        confirmTitle: null,
        confirmMessage: null,
        scriptName: "post_stock_move",
      },
      {
        name: "cancel_move",
        label: "Cancel Move",
        fromStates: ["draft"],
        toState: "cancelled",
        variant: "destructive",
        allowedRoles: [],
        guardExpr: null,
        confirmTitle: "Cancel Stock Move",
        confirmMessage:
          "Are you sure you want to cancel this stock move? Cancelled moves are locked.",
        scriptName: null,
      },
    ],
    enabled: true,
  }),
];
