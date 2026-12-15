"use client";

import {useRouter} from "nextjs-toploader/app";
import {Controller, useForm} from "react-hook-form";
import {zodResolver} from "@hookform/resolvers/zod";
import {FolderGit2, Loader2} from "lucide-react";
import {
    Button,
    Card,
    FieldError,
    Input,
    Label,
    TextField,
} from "@heroui/react";
import {project, ProjectSchemaType} from "@/zod-schema/project";
import {useCreateProject} from "@/hooks/use-project";

export default function CreateProject() {
    const router = useRouter();
    const {mutate, isPending} = useCreateProject();

    const form = useForm<ProjectSchemaType>({
        resolver: zodResolver(project),
        defaultValues: {
            name: "",
            repoUrl: "",
            internalPort: 3000,
        },
        mode: "onTouched",
    });

    const onSubmit = (values: ProjectSchemaType) => {
        mutate(values, {
            onSuccess: (res) => {
                form.reset();
                //@ts-ignore
                if (res?.data?.id) {
                    //@ts-ignore
                    router.push(`/dashboard/projects/deployments/${res?.data?.id ?? ""}`);
                }
                router.refresh();
            },
        });
    };

    return (
        <div className="flex items-center justify-center px-4 py-8">
            <Card className="w-full max-w-lg p-6">
                <Card.Header className="flex flex-col items-center space-y-1 text-center pb-6">
                    <div className="flex justify-center mb-2">
                        <div className="rounded-full bg-primary/10 p-2.5">
                            <FolderGit2 className="h-6 w-6"/>
                        </div>
                    </div>
                    <Card.Title className="text-2xl font-bold">
                        Create New Project
                    </Card.Title>
                    <Card.Description className="text-primary">
                        Connect your Git repository and configure your deployment port
                    </Card.Description>
                </Card.Header>

                <form
                    onSubmit={form.handleSubmit(onSubmit)}
                    className="flex flex-col gap-4"
                    noValidate
                >
                    <Card.Content className="flex flex-col gap-4 p-0">
                        {/* Project Name */}
                        <Controller
                            control={form.control}
                            name="name"
                            render={({field, fieldState}) => (
                                <TextField
                                    isInvalid={fieldState.invalid}
                                    isRequired
                                    name={field.name}
                                    value={field.value}
                                    onBlur={field.onBlur}
                                    onChange={field.onChange}
                                >
                                    <Label htmlFor="project-name">Project Name</Label>
                                    <Input
                                        ref={field.ref}
                                        id="project-name"
                                        variant="secondary"
                                        placeholder="my-awesome-app"
                                    />
                                    {fieldState.error?.message && (
                                        <FieldError>{fieldState.error.message}</FieldError>
                                    )}
                                </TextField>
                            )}
                        />

                        {/* Repository URL */}
                        <Controller
                            control={form.control}
                            name="repoUrl"
                            render={({field, fieldState}) => (
                                <TextField
                                    isInvalid={fieldState.invalid}
                                    isRequired
                                    name={field.name}
                                    type="url"
                                    value={field.value}
                                    onBlur={field.onBlur}
                                    onChange={field.onChange}
                                >
                                    <Label htmlFor="project-repo">Repository URL</Label>
                                    <Input
                                        ref={field.ref}
                                        id="project-repo"
                                        variant="secondary"
                                        placeholder="https://github.com"
                                    />
                                    {fieldState.error?.message && (
                                        <FieldError>{fieldState.error.message}</FieldError>
                                    )}
                                </TextField>
                            )}
                        />

                        {/* Internal Port */}
                        {/*<Controller*/}
                        {/*  control={form.control}*/}
                        {/*  name="internalPort"*/}
                        {/*  render={({ field, fieldState }) => (*/}
                        {/*    <TextField*/}
                        {/*      isInvalid={fieldState.invalid}*/}
                        {/*      isRequired*/}
                        {/*      name={field.name}*/}
                        {/*      type="number"*/}
                        {/*      value={*/}
                        {/*        field.value === undefined || Number.isNaN(field.value)*/}
                        {/*          ? ""*/}
                        {/*          : String(field.value)*/}
                        {/*      }*/}
                        {/*      onBlur={field.onBlur}*/}
                        {/*      onChange={(val) => {*/}
                        {/*        const parsed = val === "" ? undefined : Number(val);*/}
                        {/*        field.onChange(parsed);*/}
                        {/*      }}*/}
                        {/*    >*/}
                        {/*      <Label htmlFor="project-port">Internal Port</Label>*/}
                        {/*      <Input*/}
                        {/*        variant="secondary"*/}
                        {/*        ref={field.ref}*/}
                        {/*        id="project-port"*/}
                        {/*        placeholder="3000"*/}
                        {/*      />*/}
                        {/*      {fieldState.error?.message && (*/}
                        {/*        <FieldError>{fieldState.error.message}</FieldError>*/}
                        {/*      )}*/}
                        {/*    </TextField>*/}
                        {/*  )}*/}
                        {/*/>*/}
                    </Card.Content>

                    <Card.Footer className="flex justify-end gap-3 p-0 pt-2">
                        <Button
                            type="button"
                            variant="secondary"
                            onPress={() => router.back()}
                            isDisabled={isPending}
                        >
                            Cancel
                        </Button>
                        <Button variant={"danger"} type="submit" isDisabled={isPending}>
                            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                            {isPending ? "Creating..." : "Create Project"}
                        </Button>
                    </Card.Footer>
                </form>
            </Card>
        </div>
    );
}
