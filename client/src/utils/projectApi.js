const authHeaders = (token) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
});

const readJson = async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
};

export const listProjects = async (backendUrl, token) => {
    const response = await fetch(`${backendUrl}/api/projects`, {
        headers: authHeaders(token),
    });
    return readJson(response);
};

export const saveProject = async (backendUrl, token, project) => {
    const response = await fetch(`${backendUrl}/api/projects`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify(project),
    });
    return readJson(response);
};

export const loadProject = async (backendUrl, token, projectId) => {
    const response = await fetch(`${backendUrl}/api/projects/${projectId}`, {
        headers: authHeaders(token),
    });
    return readJson(response);
};

export const deleteProject = async (backendUrl, token, projectId) => {
    const response = await fetch(`${backendUrl}/api/projects/${projectId}`, {
        method: 'DELETE',
        headers: authHeaders(token),
    });
    return readJson(response);
};
